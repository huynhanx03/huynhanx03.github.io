---
title: "Filesystem locality: how does FFS place data for a workload?"
category: "Operating System"
tags: ["filesystem", "locality", "ffs", "storage"]
description: "Trace a fragmented layout, understand FFS cylinder groups, and compare locality with current ext4 allocation."
updated: 2026-10-29
translationKey: "operating-system/filesystem-locality-and-ffs"
sources:
  - title: "Operating Systems: Three Easy Pieces, Chapter 41: Locality and The Fast File System"
    url: "https://pages.cs.wisc.edu/~remzi/OSTEP/file-ffs.pdf"
  - title: "Linux kernel documentation: ext4 high-level design"
    url: "https://docs.kernel.org/filesystems/ext4/overview.html"
  - title: "Linux kernel documentation: ext4 allocation policy"
    url: "https://docs.kernel.org/filesystems/ext4/allocators.html"
  - title: "Linux kernel documentation: ext4 global structures"
    url: "https://docs.kernel.org/filesystems/ext4/globals.html"
---

A file can have logically adjacent blocks that are physically scattered across a device. On a hard disk drive (HDD), reading that file may make the head move back and forth; positioning can take longer than transferring the data. A filesystem therefore needs to do more than find free blocks. It also needs to predict which data is likely to be used together and place it nearby.

The Fast File System (FFS) is a classic example of designing around a device's characteristics. We will use it to understand locality, fragmentation, and allocation policy, then compare it with Linux ext4's current block groups and allocator. FFS's specific structures are historical; the principle of estimating a workload and choosing placement accordingly remains useful.

## Why did the old UNIX layout make sequential access slow?

The early UNIX filesystem had a simple layout: a superblock, an inode region, a data region, and a free list of unused blocks. When it needed a block, the allocator took the next block from the free list. This was easy to build, but it did not try to keep one file's data nearby. Deleting files left scattered holes, and a new file could be assembled from those separate regions.

Suppose there are four files, each with two blocks:

```text
A1 A2 B1 B2 C1 C2 D1 D2
```

Deleting B and D leaves two free regions. Allocating a four-block file E from those regions may produce:

```text
A1 A2 E1 E2 C1 C2 E3 E4
```

Reading E in logical order now reads E1 and E2, repositions, then reads E3 and E4. The file contents are correct, but one sequential read has become multiple positioning operations. As this fragmentation accumulated, a Berkeley study cited by the book measured the old filesystem at only about 2% of total disk bandwidth. This is a historical result on the systems and workloads of that time, not a benchmark for current filesystems.

Block size also creates a trade-off. A 512-byte block wastes less space inside small files, but many small blocks increase the number of positioning operations and per-transfer overhead. Larger blocks can move more data per I/O, but a small file may use only part of its block. A filesystem must choose a unit of allocation based on both access cost and wasted space within blocks.

## Locality is a hypothesis about the workload

Two files in one directory are often opened close together in time while building a project; a file's inode and data are also commonly needed in the same operation. Placing related objects nearby reduces HDD seeks. An SSD has no mechanical head, but grouping data can still reduce the number of requests and increase their size. Locality helps in different ways depending on the device; HDD-specific tuning should not be copied blindly to every SSD.

The book tests the hypothesis “files that are near one another in the directory tree are often accessed near one another” with SEER traces. It measures the distance between two opens by counting how many edges one must travel up to reach their common ancestor: reopening the same file has distance 0; opening another file in the same directory has distance 1; moving between `proj/src/foo.c` and `proj/obj/foo.o` has distance 2 because `proj` is their common ancestor.

In the measured trace, about 7% of opens revisit the file used immediately before; nearly 40% are to the same file or another file in the same directory; roughly the next 25% have distance 2. A randomly shuffled trace has less namespace locality, but still has finite distances because every path eventually shares the root. This supports placing files in one directory nearby, while also exposing a blind spot: FFS does not automatically recognize the relationship between `src` and `obj` in sibling directories. SEER is a 1994 dataset from a particular workstation cluster, not a universal workload law.

## Cylinder groups bring metadata and data together

FFS divides an HDD into **cylinder groups**. A cylinder is a set of tracks at the same distance from the center across multiple disk surfaces; a group collects several consecutive cylinders so the regions it touches are likely to be nearby. Each group manages its own inodes and data blocks instead of putting every inode at one end of the disk and all data at the other.

In the book's FFS model, a group contains a superblock copy, an inode bitmap, a data bitmap, an inode region, and a data region. The two bitmaps tell the allocator which inodes and blocks are available; the inode and data regions hold the objects managed by that group. Copies of the superblock allow mounting to proceed if one copy is damaged.

Modern disks generally do not tell the filesystem which physical cylinder holds a logical block. Linux ext2/3/4 therefore organize logical address space into **block groups**, not literal physical cylinder groups. ext4 places static metadata by group, but backup superblocks depend on filesystem features and selected groups; FFS's “one copy per group” diagram is not a universal filesystem layout.

## Placement heuristics keep related data nearby

FFS follows a simple rule: place data likely to be used together nearby, while keeping one object from consuming all the space that related objects need.

| Object | FFS heuristic | Reason |
| --- | --- | --- |
| New directory | Choose a group with relatively few directories and many free inodes | Balance directories and leave room for child files in the same group |
| New file | Try to place its inode and data blocks in the same group | Opening a file usually requires reading its inode before its data |
| Files in one directory | Try to use the directory's group | A build or directory traversal often touches multiple files there |
| Very large file | After an initial region, place later chunks in other groups | Leave room in the first group for related files |

These are heuristics, not a guarantee that each file lands in the ideal place or that every access will be fast. A nearly full filesystem has fewer suitable free regions; data can fragment, and real workloads may differ from the allocator's assumptions.

### Creating a one-block file updates more than its data

Assume `/foo` already exists and we create `/foo/bar.txt` with 4 KiB of data. The filesystem must allocate an inode, write the data, and add the name `bar.txt` to the parent directory. In the book's model, allocating the inode and data block alone requires at least four structure writes: the inode bitmap, the new inode, the data bitmap, and the content block. The parent directory must also receive an entry pointing to the new inode, and its metadata, such as size and modification time, must be updated.

If the directory's current block has no room, the filesystem must allocate another directory block, update the data bitmap, and update `/foo`'s inode; these changes add more writes. The book's “four writes” is a count of on-disk structures in its example, not a prediction of physical I/O requests: write-back, buffering, journaling, and request merging can change how many commands reach the device. FFS tries to keep the inode, the file's data, and files in the same directory within one group, so related updates require fewer long HDD seeks. Nearby placement does not make file creation atomic or durable; those guarantees belong to [crash consistency and journaling](../crash-consistency-and-journaling/). See also the bitmap/inode trace in [filesystem implementation](../filesystem-implementation/).

ext4 also pursues locality, using its own block groups and allocator. The kernel documentation describes a multi-block allocator that tries to obtain contiguous blocks, delayed allocation that postpones placement until writeback can use more information, and an attempt to keep a file's data near its inode when possible. ext4 also tries to group a directory's file inodes with that directory when feasible. These are conditional placement decisions, not a contract that data will always remain adjacent. See [how ext4 represents files with extent trees](../filesystem-implementation/) and [File Allocation, Extents, and Locality](../filesystem-extents-allocation-locality/).

## Large files: preserve space for neighbors or read sequentially?

If one large file consumes an entire group, other files in its directory can no longer fit nearby. FFS makes an exception: its first 12 direct blocks generally stay in the inode's group; later blocks are grouped into chunks according to indirect blocks and placed in other groups. With 4 KiB blocks and 4-byte pointers, one indirect block holds `4096 / 4 = 1024` pointers, representing about 4 MiB of data. Thus, the book's example places each later large chunk in another group after the first 48 KiB.

Smaller chunks limit how much space one file occupies in each group, but make sequential reads reposition more often. Let `t_p` be positioning time and `C` the data in one chunk. One cycle consists of positioning and then transferring the chunk; the useful transfer fraction is `u = (C/R) / (t_p + C/R)`, where `R` is the transfer rate. Solving for `C` gives `C = R × t_p × u/(1-u)`. The formula shows that the chunk must grow as we ask transfer time to make up a larger share of the cycle.

Assume an average positioning time of 10 ms and a transfer rate of `40 MiB/s`. Using binary units consistently gives these approximate chunk sizes:

```text
50%: 40 MiB/s × 0.010 s = 0.4 MiB = 409.6 KiB
90%: 9 × 0.4 MiB = 3.6 MiB
99%: 99 × 0.4 MiB = 39.6 MiB
```

These values use a simple HDD model that omits queueing, caching, and other costs. The book writes `40 MB/s` and gives `409.6 KB`, `3.69 MB`, and `40.6 MB`; its first calculation uses `1024 KB/MB`, while the later MB labels are not fully consistent with that conversion. This section keeps the book's conclusion but uses one binary unit system for the arithmetic. The ratios are the key point: a 90% target needs a chunk nine times the 50% chunk; a 99% target needs 99 times as much. The more positioning cost we want to amortize, the larger the chunk must be.

The book notes that disk transfer rates improved much faster than seek and rotation times. When the mechanics change little, each positioning delay becomes more expensive relative to the data that could be transferred; under the formula, doubling the transfer rate requires doubling the chunk to keep the same `u`. FFS did not calculate chunk size with this formula: it used the inode's indirect-block structure, producing chunks around 4 MiB. At `40 MiB/s`, transferring 4 MiB takes about 100 ms; with 10 ms of positioning, useful transfer is `100/(100+10) ≈ 91%`. Current ext4 uses extent trees and delayed allocation to represent and allocate block runs; do not describe its current allocator as spreading chunks by each indirect block the way FFS did. See [the ext4 extent-tree documentation](https://docs.kernel.org/filesystems/ext4/dynamic.html).

## Historical optimizations addressed two different costs

FFS used **512-byte sub-blocks** inside a 4 KiB block so a small file would not occupy a whole block. A 1 KiB file could use two sub-blocks. When the file reached 4 KiB, the filesystem allocated a full block, copied the data there, then returned the old sub-blocks to the pool. This reduced internal fragmentation, but upgrading a file required extra work and I/O. The book also describes buffering writes into 4 KiB batches in the library to avoid that conversion in many cases. This was a mechanism in FFS's design, not a description of how ext4 handles every small file today.

Another optimization dealt with rotational delay on older disks: if reading block 0 took long enough for block 1 to pass under the head before the host issued its next request, the next read had to wait another rotation. FFS left a few sectors between consecutive blocks (rotational interleaving/parameterization), choosing the gap based on device characteristics so the host had time to request the next one. This trades waiting time for data density: in the book's example, spacing each physical block by one sector gives the host time to issue the next request, but it takes two revolutions to read all the data on a track, so it reaches only about 50% of peak bandwidth. That number belongs to the illustrated layout; it is not a general FFS or modern-drive performance figure. A controller may read ahead and cache the whole track, while the filesystem sees logical block addresses; in that case the filesystem need not arrange sectors around the spindle itself.

**Check your understanding:** why can interleaving help sequential reads but still reach only half the peak bandwidth in the example? It gives the host time to issue the next request before the corresponding sector passes, but the logical blocks are spread across the track, so reading the same data takes two revolutions.

FFS also popularized conveniences such as long filenames, symbolic links, and atomic `rename`. These are interface improvements alongside placement performance. Atomic rename does not mean the data has survived a power failure; see [Atomicity, rename, and fsync](../filesystem-fsync-rename-atomicity/).

## Check your understanding

**If `/foo`'s directory block is full when a new child file is created, what else must be updated besides the file's inode and data?** The filesystem must allocate a new directory block, mark it in the data bitmap, write the new name entry into that block, and update `/foo`'s inode. The cost therefore exceeds the book's simplified four-write count for the file's inode and data.

**A build opens `proj/src/a.c` and then `proj/obj/a.o`. Why might “files in one directory go nearby” fail to keep them nearby?** The files are in sibling directories, so their tree distance is 2. FFS's simple heuristic groups each directory independently. The SEER trace shows this kind of locality exists, but a compact policy will not necessarily detect every relationship.

**At 40 MiB/s with 10 ms of positioning, what does a 4 MiB chunk mean for a sequential read?** Transferring 4 MiB takes about 100 ms. If each chunk adds 10 ms of positioning, useful transfer is about `100 / 110 ≈ 91%`; this is an estimate under the book's model.

**The transfer rate doubles, but positioning time stays the same. How must the chunk change to keep the same bandwidth utilization?** It must double. From `C = R × t_p × u/(1-u)`, with `t_p` and `u` fixed, `C` is proportional to `R`.

**Does an SSD make every FFS locality principle irrelevant?** No. There is no mechanical head movement to reduce, but grouping data can still reduce requests, increase request size, and improve caching. Measure on the target device and workload.

## Summary

- A free list is simple but can create scattered layouts; logically sequential files then require many physical positioning operations.
- FFS organizes data into cylinder groups and places inodes, data, and directories according to locality assumptions.
- Large files create a conflict between leaving room for related files and reading sequentially; larger chunks amortize positioning more effectively.
- Sub-blocks and rotational interleaving address limits of FFS-era devices and block choices; they are not the default layout of modern filesystems.
- ext4 still uses block groups, multi-block allocation, and delayed allocation to improve locality, but these are conditional heuristics.

## Further reading

After learning why an allocator chooses a block's location, read [Crash Consistency and Journaling](../crash-consistency-and-journaling/) to understand what happens if metadata is only partially written.
