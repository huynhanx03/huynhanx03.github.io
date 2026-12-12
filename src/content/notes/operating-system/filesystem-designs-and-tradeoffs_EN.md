---
title: "Inside Filesystems: VFS, Formats, and Storage Design"
category: "Operating System"
tags: ["filesystem", "storage", "recovery", "integrity"]
description: "Understand VFS, differences in filesystem capabilities, and how filesystems map blocks, recover, and verify data."
updated: 2026-10-29
translationKey: "operating-system/filesystem-designs-and-tradeoffs"
sources:
  - title: "Linux kernel documentation: ext4 high-level design"
    url: "https://docs.kernel.org/filesystems/ext4/overview.html"
  - title: "Linux kernel documentation: ext4 checksums"
    url: "https://docs.kernel.org/filesystems/ext4/checksums.html"
  - title: "Linux kernel documentation: XFS logging design"
    url: "https://docs.kernel.org/filesystems/xfs/xfs-delayed-logging-design.html"
  - title: "Linux kernel documentation: XFS self-describing metadata"
    url: "https://docs.kernel.org/filesystems/xfs/xfs-self-describing-metadata.html"
  - title: "Btrfs documentation: design and checksumming"
    url: "https://btrfs.readthedocs.io/en/stable/dev/dev-btrfs-design.html"
  - title: "OpenZFS documentation: copy-on-write and checksums"
    url: "https://openzfs.github.io/openzfs-docs/Basic%20Concepts/Copy-on-write.html"
  - title: "Linux kernel documentation: F2FS design and recovery"
    url: "https://docs.kernel.org/filesystems/f2fs.html"
  - title: "Linux kernel source: F2FS fsync and recovery"
    url: "https://github.com/torvalds/linux/blob/master/fs/f2fs/file.c"
  - title: "Linux kernel documentation: FUSE"
    url: "https://docs.kernel.org/filesystems/fuse/fuse.html"
  - title: "Linux kernel documentation: VFAT"
    url: "https://docs.kernel.org/filesystems/vfat.html"
  - title: "Linux kernel documentation: supported filesystems"
    url: "https://docs.kernel.org/filesystems/"
---

An application can call `open`, `read`, and `write` on different filesystems without knowing where each block lives. The VFS provides a common interface; underneath, each filesystem chooses its own storage structures, metadata update rules, and recovery path. Understanding those choices prevents us from treating “the filesystem is consistent,” “the data was checked,” and “the latest write is durable” as the same claim.

We will compare five designs using the same questions: how files map to blocks, how metadata updates are protected, what checksums cover, and which trade-offs appear when the workload changes. The first four show journaling/logging and copy-on-write trees; F2FS connects those ideas to a log-structured filesystem designed around flash characteristics.

## The VFS Gives a Common Interface, Not Identical Capabilities

VFS receives system operations such as opening, reading, writing, and looking up metadata, then dispatches them to the filesystem that owns the path. Applications can therefore use a familiar set of syscalls with ext4, XFS, or a network filesystem. But a common interface does not force every format to have the same properties: a filesystem may lack hard links, may not store owners and modes in the Unix way, or may expose metadata values synthesized by its driver. An inode number returned by `stat`, for example, is a useful identifier within a filesystem; on another format it need not be a physical inode number like ext's.

FUSE places part of a filesystem implementation in a user-space process. The kernel receives an operation through VFS and sends a request over the FUSE connection to a daemon; the daemon returns data or metadata. This lets developers add filesystems without putting every format in the kernel, but the path adds kernel–user-space communication and depends on the daemon remaining available. Actual cost depends on the workload and implementation; it is not sound to claim every FUSE filesystem is always slower. The [Linux kernel's FUSE documentation](https://docs.kernel.org/filesystems/fuse/fuse.html) describes its components and connection lifecycle.

| Format family | Why you may encounter it | What to check on Linux |
| --- | --- | --- |
| **ext2, ext3, ext4** | A Linux filesystem lineage; ext3 introduced journaling in the family, and ext4 continued to extend its capabilities and structures. | Do not infer two-way compatibility from the names. The driver must understand the on-disk feature flags; a newer filesystem may enable a feature an older driver cannot handle. |
| **FAT: `msdos`, `vfat`, `exfat`** | Common on removable media because it can be exchanged across operating systems. | VFS cannot add a concept the format does not store. VFAT does not support Unix-style hard links; owner/group and mode can be presented through shared mount options such as `uid`, `gid`, and `umask` instead of being stored per file. |
| **NTFS, HFS+, and ISO 9660** | Formats associated with other operating systems or optical media. | Read/write capability depends on the driver, version, and mount configuration. An operation accepted by one filesystem may not be supported by another format. |
| **XFS, Btrfs, F2FS, and OpenZFS** | Filesystems with their own allocation, indexing, and recovery designs. OpenZFS is a separate project with Linux support; the other three are in the Linux kernel. Their mechanisms are compared below. | Compare the workload and enabled features. A product name, an old distribution default, or one benchmark result is not enough to conclude which filesystem is faster. |

This is a map of capabilities and boundaries, not a claim that Linux always has every driver available. Current VFAT documentation shows owner/group and masks can be set with mount options; the kernel filesystem index lists implementations separately. Details in the book that describe defaults at publication time—for example, a distribution's default filesystem or common USB format—depend on the date and distribution.

## Five filesystems, five ways to combine mechanisms

| Filesystem | Structures and update path | Recovery and data checks | Costs to remember |
| --- | --- | --- | --- |
| **ext4** | Divides space into block groups to place inodes and blocks near one another when possible; an inode commonly maps files through an extent tree. JBD2 logs metadata transactions. | The journal can recover interrupted metadata updates. `data=ordered` journals metadata and requires related file data to be written before the metadata commit; `data=writeback` and `data=journal` change the data path. When `metadata_csum` is enabled, many metadata/journal structures are checked; this does not checksum every file byte. | Locality is an allocator goal, not a promise that blocks remain adjacent. Durable application data depends on `fsync`, mount mode, and the device. |
| **XFS** | Divides the filesystem into allocation groups so multiple allocation paths can run concurrently; uses extents and B-trees for directories, extent maps, and free space. | A write-ahead log protects metadata transactions. Long operations can connect several transactions with intent items so recovery can complete or clean up work left in progress. The v5 format has self-describing metadata and CRC32C; metadata verification does not itself confirm that file bytes contain what the application intended. | B-trees and allocation groups support large scale, but a transaction may touch several indexes and needs log-space reservations. The name “high performance” does not guarantee it will be faster for every workload. |
| **Btrfs** | Stores metadata in B-trees and uses copy-on-write (CoW): write new blocks, then update pointers and roots. Snapshots and reflinks share unchanged blocks; each subvolume has a root. | Btrfs checksums data and metadata by default. Scrub rereads data to verify it; when a valid redundant copy exists, it can use that copy to repair an error. `fsync`/`O_SYNC` uses the tree log so every sync need not wait for a full transaction. | CoW can fragment files and needs free space to write new versions. A checksum detects an error; without valid redundancy, it cannot recreate the contents. |
| **OpenZFS** | Organizes a pool as a CoW block tree. To modify a block, ZFS writes a new block, writes new parent nodes, then switches to a new uberblock; snapshots retain a reference to the old root. | A block’s checksum is stored in its parent pointer. Transaction groups batch changes; the ZIL records synchronous writes that need recovery before the next transaction-group commit. Scrub verifies checksums and can repair when the pool has a good copy. | CoW adds writes along the path from a block to the root, can fragment data, and needs free space. The ZIL is not a write cache for every asynchronous write; its value depends on synchronous workloads. |
| **F2FS** | Log-structured: writes new blocks into segments instead of overwriting them in place. The NAT maps nodes to current locations, avoiding a full pointer-tree update cascade when a node moves. Six active logs by default separate hot/warm/cold nodes and data. | A checkpoint selects valid NAT/SIT copies; after a crash, roll-forward can recover file updates synchronized with `fsync`. A checkpoint verifies metadata state; it does not confirm that file data matches the application's intent. | A cleaner must find live blocks, copy them, and only then reclaim a segment. With little free space or many live blocks, cleaning can add writes and latency. Alignment with the FTL is best effort because the controller owns the actual flash mapping. |

These current designs are checked against the official [ext4 documentation](https://docs.kernel.org/filesystems/ext4/overview.html), [XFS documentation](https://docs.kernel.org/filesystems/xfs/index.html), [Btrfs documentation](https://btrfs.readthedocs.io/en/stable/Introduction.html), [OpenZFS documentation](https://openzfs.github.io/openzfs-docs/Basic%20Concepts/Copy-on-write.html), and the [Linux kernel's F2FS documentation](https://docs.kernel.org/filesystems/f2fs.html). This is a map of mechanisms, not a ranking or a claim that one filesystem is always the right choice.

## F2FS: log-structured for flash, not a CoW tree

F2FS starts from a flash-specific problem: updating a block in place is not like rewriting a sector on an HDD. The device's flash translation layer (FTL) maps logical addresses to flash locations and manages physical-block reclamation. The filesystem therefore writes new versions elsewhere and marks old versions obsolete. This is related to log-structured design, but it does not mean every write forms one perfect sequential stream or that F2FS knows the physical NAND layout.

### NAT cuts off a cascading update path

A conventional pointer tree can make a leaf change propagate through its parents: changing a data block updates the node that points to it, and may require updates to the inode and indexes above it. F2FS stores nodes in movable blocks and uses a **Node Address Table (NAT)** to map a node ID to its current block. When a node moves, NAT updates that node's address; the filesystem does not have to rewrite the entire chain of parents merely because the node's location changed. NAT does not eliminate all metadata updates; it adds an indirection layer that cuts down their propagation path.

F2FS has six active logs by default: hot, warm, and cold logs for both nodes and data. Directory metadata, frequently changing nodes, less frequently changing nodes, and cold data can be directed into different streams. The aim is to avoid moving every kind of data together during cleaning. These are write-behavior hints, not a guarantee that an application will always be classified correctly or that every device exposes six hardware write streams.

### Checkpoints record which metadata copies are valid

On disk, F2FS has major areas for the superblock, checkpoint (CP), Segment Information Table (SIT), NAT, Segment Summary Area (SSA), and data/node blocks. SIT tracks valid-block counts and bitmaps for segments; SSA records ownership information so the cleaner can trace blocks back to files or nodes; NAT resolves node IDs to addresses. A checkpoint stores the state used at mount to select the corresponding NAT/SIT copies. CP, NAT, and SIT use two alternating shadow copies. At startup, the filesystem finds the newest valid checkpoint instead of assuming the last partially written update is complete.

A checkpoint is a metadata snapshot at one point in time. It lets the filesystem mount a consistent state, but a periodic checkpoint does not necessarily occur after each `fsync`. If a file is synchronized after the checkpoint, F2FS can use fsync information to roll that file's update forward during recovery. The current kernel code organizes data/nodes and fsync marks for this path; `fsync_mode` and the device's flush behavior affect the actual contract. So “roll-forward exists” does not mean every unsynchronized update is retained, nor can it overcome a device that falsely reports a successful flush.

### The cleaner trades free space for background work

Out-of-place writes leave old blocks that are no longer referenced. When F2FS needs an empty segment, the cleaner chooses a victim, uses summaries and parent indexes to identify live blocks, copies those live blocks elsewhere, then reclaims the segment. F2FS has a background cleaner that can run while the system is idle and an on-demand cleaner when free segments are low; current documentation describes greedy selection for on-demand work and cost-benefit selection in the background. A segment with many live blocks costs more to clean. As the filesystem fills and live data become more scattered, cleaning can add write amplification and unpredictable latency.

F2FS aligns the checkpoint area to segment boundaries and the Main area to zone boundaries. It uses sections to try to match the FTL's garbage-collection unit and distributes logs across zones when it can. But the FTL is a separate layer: the physical flash mapping, garbage collection, and erase units are usually hidden. Filesystem-level alignment may help the device, but it cannot guarantee zero write amplification or that F2FS will always outperform ext4 or Btrfs. The kernel's [F2FS design documentation](https://docs.kernel.org/filesystems/f2fs.html) describes NAT, CP, logs, and cleaning; the [F2FS `fsync` source](https://github.com/torvalds/linux/blob/master/fs/f2fs/file.c) shows how synchronization uses recovery information and device flushes according to configuration.

## Trace an append that needs a new extent

Assume a file already contains data and an application appends another 4 KiB. The old file ends partway through an extent, so the filesystem must find free space, write the new data, and update the mapping so later reads can find it.

1. **Allocate:** The allocator finds a suitable free region. ext4 searches within a block group; XFS updates the free-space structures of an allocation group; Btrfs and OpenZFS allocate space for new blocks under their CoW models; F2FS writes the new version into a log/segment and lets the old location become garbage.
2. **Update the mapping:** The filesystem updates the file extent, size, and related metadata. With ext4/XFS, these structural changes go through a journal/log transaction. With Btrfs/OpenZFS, new nodes are written and pointers lead toward a new root.
3. **Crash before the application calls `fsync`:** Recovery must restore a structurally valid filesystem. ext4/XFS replay journal/log records; Btrfs/OpenZFS select a valid CoW tree; F2FS loads a valid checkpoint and can roll forward only eligible updates from an earlier completed `fsync`. The append in this trace was not synchronized and may be lost; that does not by itself mean the filesystem is damaged.
4. **The application needs durable data:** It calls `fsync(fd)` and checks the returned error. Btrfs has a tree log for the `fsync` path; OpenZFS records a synchronous intent in the ZIL; F2FS writes recovery information and flushes according to `fsync_mode`; ext4 and XFS follow their sync contracts through the filesystem, mount mode, and device. A successful `write()` alone does not prove the new 4 KiB will survive power loss.

The application boundary still matters. If an operation creates or renames a directory entry, syncing file contents does not necessarily sync the name in its directory; the application must understand and sync the relevant objects. [The `fsync` and `rename` note](../filesystem-fsync-rename-atomicity/) follows that boundary separately.

## Consistency, integrity, and durability answer different questions

| Question | Related mechanism | What it does not guarantee by itself |
| --- | --- | --- |
| After a crash, do inodes, directories, and block maps still have valid references? | Journal/log recovery or CoW transaction updates | That the application's last intended content is durable |
| Does a readable block still match its stored checksum? | Checksums and verification on read/scrub | That the matching contents are the newest version; a checksum also does not authenticate the author |
| Can the system repair detected corruption? | A mirror, parity, or another copy already known to be good | Recovery when every copy is wrong or missing |
| What does a successful `write`/`fsync` mean? | The syscall, filesystem, flush, and device contracts | That a higher-level application transaction was stored correctly |

Thus, a journal does not replace checksums; checksums do not replace redundancy; a snapshot does not replace an independent backup; and none of them replaces the application's commit protocol. See also [journaling and crash consistency](../crash-consistency-and-journaling/) and [filesystem integrity and recovery](../filesystem-integrity-and-recovery/).

## Check your understanding

**After power loss, a file contains a complete old block and its checksum matches. Must corruption have occurred?** No. The old block may still be valid even though the new write was not durable. A checksum only answers whether the data matches the check value for that version; determining which write was acknowledged requires the transaction and durability contract.

**Btrfs detects a checksum mismatch on a one-device filesystem with no other copy. Can scrub restore the contents by itself?** No. It can detect and report the error, but it needs redundancy or a backup containing the correct data to replace it.

**F2FS has a valid checkpoint from before a file was synced, then loses power just after `fsync`. Does the checkpoint contain that update?** It may not. A checkpoint is a metadata boundary; F2FS has roll-forward recovery that uses fsync information to recover a file update made after that boundary. Recovery does not turn unsynchronized `write()` calls into durable data, and durability still depends on the sync mode and the device's actual flush behavior.

## Read next

Read [log-structured filesystems](../log-structured-filesystems/) for a closer look at segments, inode maps, cleaning, and roll-forward; read [filesystem locality and FFS](../filesystem-locality-and-ffs/) to see how block placement affects I/O; read [filesystem integrity](../filesystem-integrity-and-recovery/) to follow checksums, scrub, and recovery limits.
