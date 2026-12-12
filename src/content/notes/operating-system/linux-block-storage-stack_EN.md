---
title: "The Linux Block-Storage Stack: Devices, Partitions, Mappers, and Filesystems"
category: "Operating System"
tags: ["linux", "block device", "device mapper", "storage"]
description: "Trace a request from the filesystem through the block layer to NVMe/SCSI, including mapper and RAID layers."
updated: 2026-10-29
translationKey: "operating-system/linux-block-storage-stack"
sources:
  - title: "Linux kernel documentation: VFS and page cache"
    url: "https://docs.kernel.org/filesystems/vfs.html"
  - title: "Linux kernel documentation: blk-mq"
    url: "https://docs.kernel.org/block/blk-mq.html"
  - title: "Linux kernel documentation: volatile write-back cache control"
    url: "https://docs.kernel.org/block/writeback_cache_control.html"
  - title: "Linux man-pages: fsync(2)"
    url: "https://man7.org/linux/man-pages/man2/fsync.2.html"
---

A file read or write on a block-backed filesystem may pass through the VFS, filesystem, page cache, block mapping, device mapper, and driver before reaching a controller. Device mapper is a stacked block-device layer, so a request may be mapped to another device before reaching its driver's queue. A page-cache hit needs no device request; network and memory-backed filesystems follow different paths. These layers allow encryption, LVM, RAID, and different devices to be combined while the filesystem still uses a block interface.

## Block devices and partitions

A block device represents a storage region that can be read or written in blocks or sectors. A partition table describes logical regions on a device; a filesystem is created on a partition or logical volume. NVMe and SCSI names reflect bus and namespace topology, not an inherent ordering.

## Device mapper

Device mapper maps logical blocks to other devices. LVM uses it for logical volumes; dm-crypt encrypts blocks; multipath selects among several paths to storage; and RAID may stripe or mirror data. Stacking many layers makes latency and error paths harder to debug.

## Follow one read through the layers

Assume `/var/lib/app/data.db` lives on an ext4 filesystem backed by an NVMe partition through a `dm-crypt` mapping. This is an illustrative topology; a real system may use different layers or none.

| Step | What happens when an application reads part of the file |
| --- | --- |
| 1. File interface | `read(fd, buffer, length)` enters the VFS through the file descriptor. The VFS calls the appropriate filesystem operation, and the filesystem identifies the file range. |
| 2. Page cache | If the requested bytes are cached, Linux can copy them to the process without issuing device I/O. On a cache miss, the filesystem prepares a read and may request nearby data as readahead. |
| 3. File-to-block mapping | The filesystem locates the blocks that contain the file range on its backing device. If device mapper is present, that layer redirects or transforms the logical blocks; `dm-crypt` decrypts data read from the device. |
| 4. Block queues | The block layer represents I/O as requests. With Linux's multi-queue block layer, requests may be grouped or merged and dispatched through a hardware queue; there is no general guarantee that completions follow submission order. |
| 5. Device and return path | The driver submits a command to the controller. On completion, status travels back through the lower block layers. The filesystem can then make the page-cache data available and wake the waiting read. |

These are responsibilities, not a fixed function-call sequence. Direct I/O, network filesystems, memory-backed filesystems, readahead, and mapper stacking can change the path. When diagnosing a read, first ask whether it reached the block device at all: a cache hit does not create a new device read.

## Requests and completions

The filesystem submits block I/O; the block layer may merge or split work, queue it, and dispatch it; the driver sends commands to the controller; and completion status travels back up. A completion may report an error, and upper layers decide whether to retry or return it to the caller. Completion order need not match submission order, so layers that require ordering must enforce it. A device timeout should be distinguished from filesystem corruption.

## A successful `write()` does not mean durable storage

With buffered I/O, `write()` may copy bytes into the page cache and mark those pages dirty. It can return before writeback sends them to the device. Background writeback or a file synchronization request then starts the lower path:

1. The filesystem maps dirty file ranges to blocks on its backing device and submits I/O.
2. Device-mapper layers, if present, map or transform requests before they reach the underlying device queue.
3. The block layer and driver send requests to the controller. A device with a volatile write cache may report an ordinary write as complete while the data remains in that cache.
4. When the application requests synchronization, the filesystem and block layer use a flush or Force Unit Access (FUA) when needed. A flush pushes earlier writes out of the volatile cache before the operation it protects; FUA requests that the write carrying that flag is not reported complete until its data has been committed to non-volatile storage. The filesystem and block layer choose the sequence required by the device.

On Linux, `fsync(fd)` requests synchronization of the file's data and associated metadata, then waits for the device to report completion. A successful `write()` alone does not establish that boundary. A successful `fsync()` is the durability boundary promised by the filesystem, block stack, driver, and device honoring their contracts; firmware or hardware that lies about flush completion can still break the assumption. If the operation created or renamed a file, syncing the file does not necessarily make its directory entry durable; the containing directory may also need `fsync()`.

For page-cache states and the difference between `write()` and `fsync()`, continue with [page cache, buffered I/O, and direct I/O](../page-cache-buffered-direct-io/). The temporary-file, rename, and directory-sync sequence is covered in [safe file replacement with `fsync` and `rename`](../filesystem-fsync-rename-atomicity/).

## Summary

- A cache hit may return data from RAM without issuing a new device read.
- Device mapper provides logical block layers for LVM, encryption, multipath, and some RAID configurations.
- Block requests may be merged or split; asynchronous completions need not follow submission order.
- `write()` may only update dirty page-cache data; `fsync()` requests synchronization through the storage stack.
- Syncing a file does not necessarily make its directory entry durable.
- Device errors, timeouts, and filesystem errors belong to different layers.
- Inspect the actual topology with `lsblk`, `dmsetup`, and appropriate NVMe/SCSI tools.

## Check your understanding

**Does a filesystem always sit directly on a physical disk?** No; it may be on a mapper, RAID, or encryption layer.

**Does a `/dev/dm-0` name identify the volume clearly?** No; use mapper metadata or symlinks.

**Does a block error necessarily mean data is lost?** Check retries, redundancy, and filesystem recovery.

**An application writes data and reads the new bytes back. Does that prove the data will survive power loss?** No. The read may have hit page cache; sync the file and, after a create/rename, possibly the directory as well.

## Further reading

RAID and device mapper provide logical layers; SSD endurance and write behavior still apply underneath. Figure 4-2 in *How Linux Works* gives the general layered model; this trace connects it to current Linux page-cache, multi-queue, and flush behavior without implying every filesystem uses the same implementation.

## Sources

- Brian Ward, *How Linux Works*, 3rd ed., Chapter 4, §§4.1–4.2, Figure 4-1–4-2: partition/device boundaries and access through a filesystem or raw block device.
- Linux kernel documentation: [VFS and page cache](https://docs.kernel.org/filesystems/vfs.html), [multi-queue block I/O](https://docs.kernel.org/block/blk-mq.html), and [volatile write-back cache control](https://docs.kernel.org/block/writeback_cache_control.html).
- Linux man-pages [`fsync(2)`](https://man7.org/linux/man-pages/man2/fsync.2.html): file data and metadata synchronization and the limit involving directory entries.
