---
title: "Log-structured filesystems: batching writes, locating versions, and reclaiming segments"
category: "Operating System"
tags: ["filesystem", "log structured", "storage"]
description: "Follow an update from its segment through the inode map, checkpoint, cleaner, and recovery path."
updated: 2026-10-28
translationKey: "operating-system/log-structured-filesystems"
---

When an application creates a small file, the filesystem writes more than the file's contents. It may create an inode, update a directory, mark free space as allocated, and change related metadata. On an HDD, many small writes can make the head move repeatedly. The total data is small, but each request still pays positioning and rotational costs.

A log-structured filesystem (LFS) changes how it organizes writes. Instead of immediately overwriting old blocks, it buffers new data and metadata in memory, then writes them as a large, contiguous segment in unused space. In return, old versions become garbage that must be reclaimed, and the filesystem needs a way to find the current version after normal writes and crashes.

## Batch updates into one write

Suppose a program modifies four blocks of file j, then appends one block to file k. LFS can batch the new data blocks and the new inodes for both files into a segment. The book's example segment contains seven blocks: four blocks for j, j's inode, k's new data block, and k's inode. A real filesystem must also write the relevant inode-map pieces and directory metadata. The chapter notes that even creating a one-block file in FFS requires updates to six items: the new inode, inode bitmap, directory data, directory inode, file data block, and data bitmap. LFS batches such updates into one large transfer. This avoids many small writes, though it does not remove every RAID cost.

The key is that the device receives one long write region instead of many small requests. Writing two adjacent blocks but issuing the requests far apart in time may still be slow: while waiting, the HDD can rotate past the desired location, leaving the next request waiting for nearly a full rotation. Batching enough updates amortizes positioning over many bytes.

A simple HDD model estimates how much data an LFS should batch. Let T_position be positioning time, R_peak be peak transfer rate, and D be the amount written in one batch. The write takes T_position + D/R_peak, so the effective rate is D/(T_position + D/R_peak). Solving for a target fraction F of peak gives:

**D = (F / (1 − F)) × R_peak × T_position**

With 10 ms positioning time and a 100 MB/s peak rate, a 90% target needs D = 9 MB. A 95% target needs 19 MB; a 99% target needs 99 MB. The closer the target is to peak, the larger the segment must be. The book says real segments are usually a few megabytes; the required size still depends on the target and disk. A larger buffer consumes more memory and may delay a change before it is written. This is the book's simplified HDD model, not a performance prediction for every device or filesystem.

## Find the newest inode version

When a write goes to a new location, an inode no longer has one fixed disk address. Given only an inode number, the filesystem would not know which inode version to read. LFS uses an extra mapping structure:

| Structure | What it helps locate |
| --- | --- |
| Checkpoint region (CR) | The newest pieces of the inode map |
| Inode map (imap) | The current disk location of each inode number |
| Inode | The file's data blocks |
| Directory | The mapping from a filename to an inode number |

Follow one data block D belonging to inode number k. LFS writes D at address A0, writes a new inode I[k] at A1 pointing to A0, then writes an inode-map piece at A2 mapping k → A1. The checkpoint region lives at a fixed location and points to the newest imap pieces. Opening the file follows CR → imap → inode → data.

A directory still points to inode number k, not to the inode's physical address. When the inode moves from A1 to a new location, LFS updates only the imap. It does not have to update the file's directory, that directory's parent, and every directory along the path to the root. The inode map is an indirection layer that prevents this recursive update chain.

The inode map is not rewritten at one fixed location after every file change. LFS writes the updated imap piece near the other changes in its segment. If the imap always lived in one fixed place, each data update would have to seek to that location, undermining sequential writing.

## Read a file after mounting

If nothing is in memory, LFS reads the checkpoint region to locate the newest imap pieces, then loads the inode map into its cache. Given an inode number, it looks up the current inode and follows its pointers to the data block. In the common case, once the imap is cached, the extra work compared with a conventional Unix filesystem is the mapping lookup; reading the data still uses the inode's direct or indirect pointers.

A pathname such as /home/mai/notes.txt also requires directory traversal. Each directory stores name-to-inode-number pairs. After finding notes.txt's inode number, LFS consults the imap to find the newest inode. A directory does not store a physical inode address, so the inode can move without breaking every name that refers to it.

## An old block can still be live

Writing a new version does not mean every old block immediately becomes garbage. If block 0 is overwritten, LFS writes a new block 0 and a new inode; the old block 0 and old inode become garbage. But if the file merely appends block 1, the new inode may still point to the old block 0 and to the new block 1. In that case, old block 0 remains live.

| Operation | Old data block | Old inode |
| --- | --- | --- |
| Overwrite block 0 with new contents | The previous version becomes garbage | The previous inode becomes garbage |
| Append block 1 | Old block 0 remains live because the new inode still points to it | The previous inode becomes garbage |

This distinction matters when reclaiming space. If a cleaner frees an old block still referenced by the current inode, the filesystem loses live data.

## The cleaner identifies live blocks

LFS divides the log into segments so it can both write large batches and reclaim space by region. When it needs free space, the cleaner reads M old segments, identifies their live blocks, copies those live blocks into N new segments where N < M, then marks the M old segments reusable. If the selected segments contain many live blocks, much of the I/O merely relocates data; victim selection therefore affects write performance.

Each segment can include a summary that records the inode number and file offset of each block. For a block at address A, the cleaner reads (inode number N, offset T) from the summary, follows the imap to the current inode, then checks inode[T]. If inode[T] still equals A, the block is live; otherwise it is an old version. A version number can make some checks cheaper: after a file is deleted or truncated, the cleaner can reject blocks with an old version before reading the inode.

The classic policy in the book distinguishes hot and cold segments. Hot segments are overwritten frequently; waiting can let more of their blocks become garbage and reduce the amount to copy. Cold segments change little, so cleaning them sooner may be useful when free space is needed. Cleaning can run periodically, while the disk is idle, or when space runs low. This is a heuristic, not a policy that is optimal for every workload. Buffering for too long can also delay read I/O behind a large write batch and reduce the benefit for workloads that call fsync frequently; the chapter cites historical research on this trade-off.

## Checkpoints, crashes, and roll-forward

The checkpoint region is a fixed starting point for finding the inode map, but a partially written checkpoint could leave the filesystem unsure which state is valid. In the book's design, LFS keeps two checkpoint regions at opposite ends of the disk and alternates updates. An update writes a header with a timestamp, then the body, then a final block with a timestamp. After a crash, the filesystem chooses the newest copy whose timestamps are consistent.

A checkpoint is written periodically, so it may be older than segments already written afterward. LFS begins recovery from the latest valid checkpoint and scans forward through the log for later valid segments. Roll-forward applies the valid updates it finds after that checkpoint. Thus, the checkpoint is a recovery starting point: it is not a copy of every file's contents and does not guarantee that every change before a crash will survive.

## Where the idea appears today

Writing a new version elsewhere and switching references to it is a shared idea in log-structured and copy-on-write designs. It reduces in-place updates but requires version management and space reclamation. NetApp WAFL turns some old versions into snapshots users can use to recover a file that was overwritten or deleted, then still reclaims older versions later. Btrfs is a copy-on-write filesystem with extent trees, snapshots, checksums for data and metadata, and scrubbing. It shares some design motivations with LFS, but it is not a direct copy of the LFS model in the book. The [Linux kernel's Btrfs documentation](https://docs.kernel.org/filesystems/btrfs.html) describes its current features.

SSDs also write through a flash translation layer (FTL), where the controller maps logical blocks to flash locations and reclaims physical blocks. A filesystem with log-structured or copy-on-write behavior can therefore interact with the storage device's own write and garbage-collection paths. We cannot conclude that an LFS is always faster on an SSD just because the device has no mechanical head.

## Check your understanding

**How much should be buffered to target 95% peak in the 10 ms, 100 MB/s example?** Substitute F = 0.95: D = 0.95/0.05 × 100 MB/s × 0.01 s = 19 MB.

**File k has block 0 at A0. It appends block 1 at A4, and the new inode points to A0 and A4. Is A0 live?** Yes. The cleaner checks the current inode and sees that offset 0 still points to A0.

**Why does LFS need an inode map if a directory already contains the filename?** The directory gives the inode number; the inode map tells LFS where that inode number currently lives. If the directory stored a physical address, moving an inode would force directory updates that could cascade to parent directories.

**Can roll-forward recover every operation that happened after a checkpoint?** No. It applies only valid segments it finds. An update that was not persisted or was only partially written may not exist after recovery.

## Read next

Compare [journaling and crash consistency](/en/notes/operating-system/crash-consistency-and-journaling/) with LFS. Then read [filesystem integrity and recovery](/en/notes/operating-system/filesystem-integrity-and-recovery/) to distinguish metadata recovery from corruption detection.
