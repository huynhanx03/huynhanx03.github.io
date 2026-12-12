---
title: "Filesystem implementation: blocks, inodes, and free space"
category: "Operating System"
tags: ["filesystem", "block allocation", "inode"]
description: "Explore superblocks, inodes, bitmaps, data blocks, and how filesystems map large files."
updated: 2026-10-29
translationKey: "operating-system/filesystem-implementation"
sources:
  - title: "Linux kernel documentation: ext4 high-level design"
    url: "https://docs.kernel.org/filesystems/ext4/overview.html"
  - title: "Linux kernel documentation: ext4 directory entries"
    url: "https://docs.kernel.org/filesystems/ext4/directory.html"
  - title: "Linux kernel documentation: ext4 extent trees"
    url: "https://docs.kernel.org/filesystems/ext4/dynamic.html"
  - title: "OSTEP file-implementation homework README"
    url: "https://github.com/remzi-arpacidusseau/ostep-homework/blob/master/file-implementation/README.md"
  - title: "OSTEP VSFS simulator source"
    url: "https://github.com/remzi-arpacidusseau/ostep-homework/blob/master/file-implementation/vsfs.py"
---

Applications see files and directories; storage devices operate on blocks. A filesystem maps logical concepts to blocks, tracks which blocks are used, and updates metadata so it can be mounted again after reboot.

## Basic metadata regions

A traditional filesystem may contain a superblock with overview information, an inode table, a bitmap/free-space map, and data blocks. Modern filesystems may use trees, extents, journals, checksums, and other structures. The classic diagram teaches roles; it does not describe every exact format.

## Build a VSFS layout you can calculate

The book uses VSFS (*Very Simple File System*) to follow individual blocks; it is not a required layout for Linux or modern filesystems. Assume a 64-block partition with 4 KiB blocks. One example reserves block 0 for the superblock, block 1 for the inode bitmap, block 2 for the data bitmap, blocks 3–7 for the inode table, and blocks 8–63 for file data.

| Region | Blocks | Role |
| --- | --- | --- |
| Superblock | 0 | Describes the filesystem: inode/data-block counts, region locations, and a filesystem identifier |
| Inode bitmap | 1 | Tracks whether each inode is free or allocated |
| Data bitmap | 2 | Tracks whether each data block is free or allocated |
| Inode table | 3–7 | Stores fixed-size inodes |
| Data region | 8–63 | Stores file and directory contents |

With 256-byte inodes, one 4 KiB block holds 16 inodes; five table blocks hold 80. This is a different limit from content capacity: a filesystem may have data blocks left but no inode available for a new file.

We can calculate the location of inode 32 without scanning the table. The table starts at 12 KiB, so this inode's offset is `32 × 256 = 8192` bytes; its absolute byte address is `12 KiB + 8 KiB = 20 KiB`. With the book's 512-byte sectors, that is sector `20 × 1024 / 512 = 40`. In general, `inode_byte = inode_table_start + inumber × inode_size`; conversion to a sector or block depends on the device and filesystem address units.

An inode must map file offsets to data blocks. An inode also records the file type, permissions, owner/group, size, timestamps, and hard-link count; the exact fields and widths depend on the filesystem format. An inode is metadata and a map to contents, not a container for every file byte.

## How does an inode map file offsets to blocks?

One design uses direct pointers for the start of a file and indirect pointers for larger files. An indirect pointer refers to a block containing more block addresses. This favors small files: common accesses need no extra index block. Very large files require more metadata and more lookup steps.

The book's example assumes 4 KiB blocks and 4-byte block addresses. One indirect block therefore holds `4096 / 4 = 1024` addresses. With 12 direct pointers, one single-indirect block, and one double-indirect block, the mapping capacity is `(12 + 1024 + 1024²) × 4 KiB`, roughly 4 GiB. Adding a triple-indirect block gives `(12 + 1024 + 1024² + 1024³) × 4 KiB`, roughly 4 TiB. These are theoretical limits of the example structure; actual file-size limits also depend on the format, address width, and filesystem.

An extent describes a contiguous run of blocks by its starting location and length. A file may have multiple extents when fragmented. Extents are compact and fast when data lies in long runs, but fragmented free space requires managing more extent metadata. See [File Allocation, Extents, and Locality](../filesystem-extents-allocation-locality/) for the comparison with linked allocation and layout trade-offs.

In Linux ext4, an inode's `i_block` may contain a direct/indirect map or the root of an extent tree, depending on the inode flag. With extents, leaf nodes describe contiguous logical block ranges, while internal nodes point to lower-level nodes. The root can live inside the inode, so the first extents do not need a separate metadata block. Direct/indirect pointers in VSFS are therefore a useful model for learning how block lookup works, while the extent tree is the representation to recognize in current ext4. See the [ext4 extent-tree documentation](https://docs.kernel.org/filesystems/ext4/dynamic.html).

## Block allocation

A bitmap uses one bit per block to track free/allocated state; other structures may use a free list or tree. When writing a file, the filesystem chooses blocks and updates inode mapping, size, and metadata. An interrupted update can leave structures inconsistent without a recovery mechanism.

Bitmaps make free/used state easy to inspect by group; a free list links unused blocks with pointers; a tree can describe contiguous free ranges compactly on large devices. Allocation must find a suitable region and update both the allocation map and inode. One ext2/ext3 heuristic mentioned in the book searches for a run of about eight free blocks when allocating a new file, increasing the chance of contiguous placement. This is an example from the book's edition, not a guarantee that current filesystems allocate exactly eight blocks.

Choosing nearby blocks often improves locality, but files can fragment as a system ages. Allocation balances fast search, coalescing free regions, and scalability.

## Trace a workload and resource exhaustion

The OSTEP homework README gives a sample trace with seed `16`. In the initial filesystem, inode `0` and data block `0` belong to the root directory. A `1` in a bitmap means that entry is allocated; entries absent from the bitmap remain free. The seed `16` table below reproduces the README; the seed `17–24` traces later in this section were run with the simulator itself.

| Operation | Inode and data changes | Inode bitmap / data bitmap |
| --- | --- | --- |
| Initial state | Root inode `0` uses block `0`. | `10000000` / `10000000` |
| `creat("/y")` | Allocate inode `1` to an empty file: `f, addr=-1, ref=1`; add the name `y` to root. The file needs no data block for its contents yet. | `11000000` / `10000000` |
| Write one block to `/y` | Allocate data block `1`, set `addr=1`, and store the sample content `u` there. | `11000000` / `11000000` |
| `link("/y", "/m")` | Add another name pointing to inode `1`; its `ref` count changes `1→2`. No new inode or data block is allocated. | `11000000` / `11000000` |
| `unlink("/m")` | Remove one name; `ref` changes `2→1`. Since `/y` still points to the inode, inode `1` and block `1` remain allocated. | `11000000` / `11000000` |
| `creat("/z")` | Allocate inode `2` to another empty file; the data bitmap does not change. | `11100000` / `11000000` |
| `mkdir("/f")` | Allocate inode `3` and block `2` for the directory; the block contains `.` pointing to `3` and `..` pointing to `0`. Root has a child directory, so its reference count changes `2→3`; the new directory's count is `2`. | `11110000` / `11100000` |

The OSTEP Chapter 40 homework uses this simulator to distinguish inode allocation from data-block allocation. The exact README and simulator revisions checked for this walkthrough have blob IDs `9fb9278f3f00ebe4c025ba34db4a433b1e27fde1` and `e0cad8492f55bd3191682df61f94e12a9b08709f`. Use `-c` to print each operation with the resulting state; `-r` prints only the operation sequence so you can reconstruct the state yourself. In the tables, `write(path)` means `open(..., O_APPEND)`, one `write(..., BLOCKSIZE)`, and `close()`.

The trace shows that similar-looking operations consume different resources: an empty regular file uses an inode but no content block; a hard link adds a name and increments the link count; a new directory needs both an inode and a block for `.` and `..`. Removing one hard link does not free the file while another name still refers to the same inode.

In `vsfs.py`, each bitmap is scanned upward from index `0` and allocates the first free entry. This is a rule of the teaching simulator, not a claim about ext4 or every filesystem. The workload generator retries when an operation is invalid or cannot be performed; each printed row is therefore a successful operation.

### Chapter 40 homework: read VSFS traces and infer allocation

#### Question 1: infer operations from state changes (seeds 17–20)

These are the operation sequences printed by `python3 vsfs.py -s SEED -c` with the defaults of eight inodes, eight data blocks, and ten requests. The generated names vary; infer what each operation did by comparing consecutive states.

| Seed | Operation sequence in order |
| --- | --- |
| `17` | `mkdir("/u")` → `creat("/a")` → `unlink("/a")` → `mkdir("/z")` → `mkdir("/s")` → `creat("/z/x")` → `link("/z/x", "/u/b")` → `unlink("/u/b")` → `write("/z/x")` → `creat("/u/b")` |
| `18` | `mkdir("/f")` → `creat("/s")` → `mkdir("/h")` → `write("/s")` → `creat("/f/o")` → `creat("/c")` → `unlink("/c")` → `write("/f/o")` → `unlink("/s")` → `unlink("/f/o")` |
| `19` | `creat("/k")` → `creat("/g")` → `write("/k")` → `link("/k", "/b")` → `link("/b", "/t")` → `unlink("/k")` → `mkdir("/r")` → `mkdir("/p")` → `mkdir("/r/d")` → `link("/g", "/s")` |
| `20` | `creat("/x")` → `write("/x")` → `creat("/k")` → `creat("/y")` → `unlink("/x")` → `unlink("/y")` → `unlink("/k")` → `creat("/p")` → `write("/p")` → `link("/p", "/s")` |

Read each operation as a simultaneous change to several structures. In VSFS, `mkdir` allocates an inode and data block for the new directory, adds an entry to its parent, and increments the parent's link count. `creat` of a regular file allocates only an inode and a directory entry; its inode keeps `addr=-1` until its first write. `write` allocates a data block and records its address in the inode. `link` adds a directory entry to an existing inode and increments its link count; it does not copy the file. `unlink` removes one entry; only when the link count reaches zero are the file's inode and data block returned.

Seed `17` shows `/z/x` and `/u/b` referring to inode `4`: the link count changes `1→2`, then `2→1` when `/u/b` is unlinked, so `/z/x` remains. The following write allocates block `4`. The final `creat("/u/b")` creates a new file at inode `5`; reusing the pathname does not restore the old inode. Seed `19` shows `/b` and `/t` as hard links to `/k`; removing `/k` changes the count `3→2` but does not free the file.

Seed `20` demonstrates resource reuse: `/x` gets inode `1`, and its write gets block `1`. After `/x`, `/y`, and `/k` are unlinked, the bitmaps return to a state where only root is allocated. `/p` then reuses inode `1`, and its first write reuses block `1`. Reuse is direct evidence that the bitmap marked the old slot free.

#### Question 2: infer state from operations (seeds 21–24, `-r`)

Run `python3 vsfs.py -s SEED -r`. The `-r` flag changes the display: the program gives you operations, while you reconstruct the inode bitmap, inode table, data bitmap, directory blocks, and file contents. The sequences are:

| Seed | Operation sequence |
| --- | --- |
| `21` | `mkdir("/o")` → `creat("/b")` → `creat("/o/q")` → `write("/b")` → `write("/o/q")` → `creat("/o/j")` → `unlink("/b")` → `write("/o/j")` → `creat("/o/x")` → `mkdir("/o/t")` |
| `22` | `creat("/z")` → `write("/z")` → `unlink("/z")` → `creat("/y")` → `link("/y", "/s")` → `creat("/e")` → `creat("/u")` → `creat("/q")` → `write("/q")` → `mkdir("/d")` |
| `23` | `mkdir("/c")` → `creat("/c/t")` → `unlink("/c/t")` → `creat("/c/q")` → `creat("/c/j")` → `link("/c/q", "/c/h")` → `unlink("/c/h")` → `link("/c/q", "/r")` → `write("/c/q")` → `creat("/g")` |
| `24` | `mkdir("/z")` → `creat("/z/t")` → `creat("/z/z")` → `write("/z/z")` → `creat("/y")` → `write("/y")` → `write("/z/t")` → `link("/y", "/x")` → `unlink("/x")` → `mkdir("/z/w")` |

Track slots as they are freed and allocated again to identify the policy:

| Seed | Evidence to calculate | Conclusion |
| --- | --- | --- |
| `21` | Root uses inode/block `0`; `/o` uses inode/block `1`; `/b` gets inode `2`, and its write gets block `2`. `unlink("/b")` frees inode and block `2`; `/o/x` then gets inode `2`, and writing `/o/j` gets block `2`. | Both inode and data bitmaps use first-free allocation. |
| `22` | `/z` gets inode `1`, and its write gets block `1`; unlinking its last name frees both. `/y` reuses inode `1`, and a later write to `/q` reuses block `1`. | When a file's link count reaches zero, its inode and block can be reused from the lowest free slot. |
| `23` | `/c/t` gets inode `2`; unlink frees it, and `/c/q` reuses inode `2`. Hard links `/c/h` and `/r` both point to inode `2`, changing its ref count without allocating an inode. Writing `/c/q` gets block `2`. | A hard link changes names and reference count; it does not copy the inode or data. |
| `24` | `/z` uses inode/block `1`; `/z/t` and `/z/z` get inodes `2` and `3`; data blocks for the first writes are `2`, `3`, and `4` in order. `/y` and `/x` both point to inode `4`. | Allocation advances to the first free slot; a hard link does not allocate another data block. |

The source's `bitmap.alloc()` scans from index `0` and stops at the first zero bit. These traces establish the policy of **this VSFS homework simulator**, not that of a real filesystem such as ext4. Do not infer that a real filesystem always chooses the lowest-numbered block: it also considers block groups, locality, extents, workload, and metadata structures.

#### Questions 3–4: where does the simulator stop when a bitmap fills?

Creating a regular file needs an inode; creating a directory needs both an inode and a data block for `.` and `..`. An empty file does not yet need a content block; its first write allocates one. Root already occupies inode `0` and data block `0`. The following seed-0 commands request 100 operations and use `-c` to expose why the trace stops:

| Configuration | Last operation printed | State inferred immediately after the operation | Why it stops |
| --- | --- | --- | --- |
| `-i 8 -d 2` | `mkdir("/g")` | Inode `0` is root and inode `1` is `/g`; block `0` is root and block `1` is `/g`. Both bitmaps start with `11`; there is no regular file. | No data blocks remain. |
| `-i 2 -d 8` | `mkdir("/g")` | The same root-and-`/g` layout; inode bitmap `11`, data bitmap `11000000`. | No inodes remain; data blocks are still free. |

These post-operation states are **reconstructed from the printed operation and simulator source**; the simulator does not print a final snapshot because it checks the bitmaps and calls `exit(1)` before the next dump. Therefore `-n 100` is a maximum request count, not a promise that 100 steps will run.

With only two data blocks, a child directory consumes the final block. An empty regular file may be created beforehand without using a data block, but its first write or a `mkdir` reaches the limit. With only two inodes, root leaves exactly one inode: one successful `creat` or `mkdir` uses it. A hard link needs no new inode and a write needs no inode, but in this simulator they cannot be attempted after the operation that fills the inode bitmap because the program exits immediately. Before exhaustion, `link` can add a name if its parent has room, and `write` can allocate a block if one remains.

Before the bitmap is full, an operation can fail because there is no inode, because `mkdir` also needs a directory block, because `write` needs a data block, or because the parent directory has no free entry. The workload generator retries failed attempts and chooses another valid operation. But as soon as a successful operation makes either bitmap full, this source exits instead of continuing so that a later `unlink` could free resources. Thus a constrained run often ends with root and the files/directories created before exhaustion; the exact final state depends on the seed and which operation used the last slot. This describes the simulator, not a universal filesystem rule.

## A directory is structured data

A directory is also a file with an inode and data blocks, but the filesystem interprets its bytes as records rather than handing them to an application as ordinary file contents. The VSFS model uses `inode number`, `record length`, `name length`, and `name` fields. `.` refers to the directory itself; `..` refers to its parent. Removing a name can mark its record unused so that the space can be reused; the exact packing rules belong to the filesystem format.

Small directories can be searched by scanning a list. As the number of entries grows, a linear scan costs more; a filesystem may index the entries with a tree or hash structure. VSFS uses a list for clarity, while a design such as XFS uses a B-tree to speed lookup and creation in large directories. Linux ext4 stores directory entries in blocks and can use an htree index; that is ext4-specific and should not be attributed to every filesystem.

Separating filename from inode lets a rename within one filesystem mostly update a directory entry instead of copying data. Moving across filesystems commonly requires copying and then deleting because inode/block mappings belong to separate filesystems.

## Caching and writeback

The kernel commonly caches file data and metadata in RAM. Repeated reads may avoid the device; writes may be grouped and flushed later. This improves speed but leaves RAM and device state different for a period.

Applications needing durability must use the right synchronization primitives and understand filesystem/device semantics. `close()` is not always equivalent to “durable through power loss.”

## Trace a cold I/O and metadata cost

Assume VSFS is mounted, so its superblock is already in RAM, but the inode and directory blocks needed for lookup are not cached. To run `open("/foo/bar", O_RDONLY)`, the filesystem starts from the root inode, whose number is known (often inode 2 in Unix examples). It reads the root directory block to find `foo` and its inode number. It then reads `foo`'s inode and directory data, finds `bar`, reads the final inode, checks permissions, and creates a file descriptor in the process's open-file table.

A path with more components, or a directory spread across more blocks, can require more lookup work. A later `read` uses the inode to locate data blocks at the current offset; it does not need the allocation bitmap because the inode and any index blocks already identify the file's blocks. A read may update access time (atime); the book's model can therefore add a metadata write, while a real filesystem's atime policy and caches may merge or avoid many updates. `close` releases descriptor state; in this simple model it does not itself issue disk I/O. Dentry, inode, and data caches make repeated access cheaper.

### Count I/O before caches combine them

In the book's uncached VSFS trace, writing a new data block can require five I/Os: read and write the data bitmap to allocate the block, read and write the inode to update its mapping and size, then write the content block. Overwriting an already allocated block does not need the allocation pair.

The worked example creates `/foo/bar` and writes three new 4 KiB blocks. The cold pathname lookup and file creation take about 10 I/Os in the VSFS timeline; each new data block adds five, for `10 + 3 × 5 = 25` I/Os before cache or write buffering. This count reveals where work comes from; it is not a prediction of device commands for a Linux `write`.

Creating a file also needs a new inode, an inode-bitmap update, a directory entry, and updates to the parent directory. If that directory must grow, the filesystem must allocate another data block and update related metadata. Write buffering, batching, journaling, and allocation policy therefore change the I/O that reaches storage. Actual counts depend on cache state, layout, transactions, and implementation.

## Summary

- A filesystem maps logical files to blocks and metadata on a device.
- Inodes, extents, and pointers connect file offsets to data blocks.
- Bitmaps/free-space structures track available capacity.
- Locality and fragmentation affect device access count.
- Caching/writeback improve speed but require durability and recovery policies.
- A cold `open` may read structures along each pathname level; normal data reads do not need the allocation bitmap.
- New-block writes and file creation amplify I/O through bitmap, inode, and directory updates.

## Check your understanding

**Does an inode usually contain all file contents?** No. It contains metadata and mappings to blocks/extents.

**Does a bitmap with many free bits mean there is one large contiguous region?** Not necessarily; free blocks may be scattered.

**Does a filesystem cache only contents, not metadata?** Many metadata structures are cached too.

**Does an empty file use a data block?** In VSFS, no: it uses an inode and directory entry. A content block is allocated on write. **Does a hard link allocate an inode?** No: it adds a name for the existing inode and increments its reference count. **If the final block is allocated, does this simulator continue so a later unlink can reuse it?** No for the checked version: it exits immediately after the operation that fills the bitmap, before the next snapshot.

## Read next

Read [Filesystem Designs and Trade-offs](../filesystem-designs-and-tradeoffs/) to compare ext4, XFS, Btrfs, and OpenZFS. Locality remains an important principle in block placement and high-performance filesystem design.
