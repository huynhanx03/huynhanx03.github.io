---
title: "Crash consistency and journaling: recovery after power loss"
category: "Operating System"
tags: ["filesystem", "journaling", "crash consistency"]
description: "Analyze multi-block updates, write ordering, journaling, and durability limits applications need to understand."
updated: 2026-10-29
translationKey: "operating-system/crash-consistency-and-journaling"
---

Creating a file may update a directory entry, inode, bitmap, and data block. If power fails after only some writes reach the device, the filesystem can become inconsistent: a name may point to an unallocated block, or a block may be allocated with no file referring to it.

## At what level is an operation atomic?

A system call can look like one operation to an application while the filesystem updates several blocks. The device need not write them all at once. **Crash consistency** asks which structures remain valid and which data survives after a crash at any point.

A successful `write()` usually means the kernel accepted some bytes; data may still be cached. `fsync()` or a corresponding primitive requests synchronization under the system contract, but the correct file and directory may both need syncing after creation or rename to ensure required metadata is durable. Check filesystem and portability details.

Appending a block may require writing three things: the new data block, an inode with a larger size and pointer to the block, and a bitmap marking the block allocated. If only the inode is written, it may point to garbage while the bitmap still says the block is free. If only the bitmap is written, the block is consumed but owned by no file. Some write orders merely lose the new append; others create inconsistency or leak space. A syscall is not a promise that all physical blocks update atomically.

## Journaling

A filesystem journal first records metadata updates or a transaction, then applies them to their home locations. After a crash, recovery reads the journal and completes or discards an uncommitted operation according to the protocol. Metadata journaling helps restore filesystem structure quickly, but does not automatically make all application data durable.

In a redo-logging model, a transaction proceeds in phases: write its begin record and updates to the journal; only after the log contents are durable write a commit/end marker; then checkpoint the new blocks to their final locations. On mount, a transaction without a commit marker is discarded; a committed transaction with incomplete checkpointing is replayed. Log and commit writes need durable ordering. If a device has a write cache, merely waiting for a write command to complete may not be enough. Filesystems use flushes, barriers, or equivalent mechanisms; details depend on implementation.

To record several blocks safely, the log needs a way to recognize a complete transaction, such as a commit marker and checksum; it cannot assume a large write reaches media in order. A crash during checkpointing does not lose a committed transaction: recovery can write the committed blocks again.

A finite journal is often circular: once a transaction is checkpointed, its log space can be released and reused.

### Why does a journal batch updates?

Creating two files in a row in the same directory can modify several shared metadata blocks: the inode bitmap allocates inode slots, a directory data block stores the new entries, and the parent directory inode gets a new modification time. The file inodes are distinct, but depending on their placement they may also share an inode block. If each create is committed immediately, those shared blocks may be written to the journal repeatedly.

Some filesystems, including ext3 in the book's example, keep changed blocks in RAM and mark them `dirty` in the transaction being collected. At commit time, one transaction contains the updates from both creates, so the journal can record each shared metadata block once instead of recording it again after each syscall. The book uses a five-second timeout as an example; that number describes its context, not a guarantee for every current filesystem or version.

Batching can reduce write traffic when operations touch the same blocks, but it extends the period when changes exist only in RAM before commit. `Dirty` means a block has changed in memory and is waiting to be written; it does not mean the change is durable. A file-creation syscall returning therefore does not, by itself, prove that metadata will survive power loss; the application needs the synchronization primitive required by the system's contract.

**Check yourself:** In the two creates above, which blocks can be shared, and why can one transaction avoid logging them repeatedly?

In metadata-only journaling, file data is not written to the journal. To prevent a recovered inode from pointing to unwritten data, ordered mode forces data blocks to disk before committing metadata. Writeback mode has weaker ordering; journaling can leave metadata consistent without preserving the newest contents. Journaling both data and metadata lowers content risk but increases writes because data is logged and then checkpointed again.

Block reuse creates a subtle case: an old journal transaction may contain directory/data for a block that has since been freed and reallocated to a new file. Blindly replaying the old transaction could overwrite new data. Some journals use revoke records to tell recovery not to replay old contents for that block.

## Stop at each boundary: where does recovery obtain the data?

Use a redo journal that records both data and metadata for an append. Initially inode `I1` has a one-block size and points to block 4; bitmap `B1` marks block 5 free. The append creates `I2` with a two-block size and an additional pointer to block 5; `B2` marks block 5 allocated; `D5` is the new content. Assume no other transactions, every write described as durable survives power loss, and a commit record is recognized as complete and belonging to the right transaction. A multi-block write is not assumed atomic.

| Power-loss point | Durable state before the crash | Recovery under the redo protocol |
| --- | --- | --- |
| During journal payload writes | Home still has I1/B1; the log may hold only part of I2/B2/D5, with no valid commit | Ignore the logged transaction; old home state remains valid |
| Payload durable, commit not durable | Home still has I1/B1; the entire payload is logged | Still ignore it: logged data alone does not prove commitment |
| Commit durable, no checkpoint yet | Log contains I2/B2/D5 and commit; home remains old | Replay all three blocks from log to home |
| Checkpoint has written only I2 | Home may temporarily have I2/B1 with D5 unwritten; the committed log still exists | Replay I2, B2, D5; rewriting I2 does not append another block |
| All three home blocks durable, log not yet freed | New home state is complete; the transaction remains logged | Replaying the same blocks produces the same result; log space can then be reclaimed |

Replay writes **new block images** to the addresses recorded in the log. It does not reexecute the “append” syscall, so replaying twice does not grow the file to three blocks. Ignoring an uncommitted transaction is also not undoing home writes: the protocol prohibited checkpointing home before commitment. If an implementation overwrites home before the log is safe, this table no longer proves recovery correct.

Log space can be reused only after the necessary checkpoint is durable and reclamation is safely recorded. Freeing the log immediately after commit breaks recovery from a crash during checkpointing: home is incomplete and the repair copy is gone. Recording block images and retaining them until checkpoint trades extra space and writes for replay-based recovery instead of reconstructing intent from disconnected metadata.

With ordered metadata journaling, D5 is absent from the log. Both D5 at home **and** the I2/B2 log payload must be durable before metadata commitment; the two groups of writes may overlap, so D5 need not finish before payload writes begin. The required boundary is commitment. This example appends into a newly allocated block; it does not establish atomicity for arbitrary overwrites of multiple existing blocks.

**Break the protocol:** Suppose the metadata commit is durable but D5 is not, then power fails. Recovery has complete I2/B2 in the log. Can it repair D5? **No.** It can restore consistent metadata, but the log has no D5 content. The new inode may point to stale/garbage contents at block 5. Metadata consistency and correct application contents are separate guarantees to check.

## What does fsck repair, and why can it be slow?

A filesystem checker commonly runs before a filesystem is made available and assumes that no other filesystem activity occurs concurrently. OSTEP describes a representative sequence of checks; the names and organization of passes vary by filesystem:

| Check | What the checker compares | Typical repair and limit |
| --- | --- | --- |
| Superblock | Filesystem size, allocated-block counts, and whether values are plausible | If the primary copy looks suspect, the system may choose a backup superblock; that copy must also be checked and is not automatically correct. |
| Block and inode bitmaps | Scan inodes and indirect/double-indirect blocks to reconstruct which blocks are referenced | Rebuild the bitmaps from valid references; if an inode points to block 5 but the bitmap says it is free, mark the block allocated. |
| Inode state | Check file type and inode fields for validity | An inode that cannot be repaired safely may be cleared from the allocated set and its inode bitmap updated; directory entries that refer to it must be handled consistently. |
| Link counts | Traverse the directory tree from the root and count entries that refer to each inode | Correct mismatched counts; an allocated inode with no directory reference may be moved to `lost+found`. |
| Duplicate block references | Check whether two inodes point to the same block | If one inode is clearly wrong, it may be cleared; alternatively, the block may be copied so each inode has its own block. The checker cannot always know which contents the user meant to keep. |
| Invalid block pointers | Check whether a pointer falls outside the filesystem | Clear the bad pointer from the inode or indirect block; the missing data cannot be inferred from the invalid address. |
| Directories | Check that target inodes are allocated, `.`/`..` appear in the expected positions, and a directory is not linked multiple times in the tree | Repair or remove an invalid entry according to filesystem rules; the checker generally does not understand ordinary user-file contents. |

For example, if a valid inode points to block 5 but the bitmap says block 5 is free, trusting the bitmap could let another file reuse that block. The checker follows inode and indirect-block references to rebuild the bitmap and mark the block allocated. Conversely, a bitmap may mark block 6 allocated when no inode points to it; rebuilding the bitmap may return it to the free pool. But if an inode points to the wrong in-range block and its allocation metadata agrees with that pointer, the structure may still look consistent even though the block contains garbage bytes. The checker cannot know which bytes the user intended.

A checker can restore metadata structure but cannot infer correct user content if a block contains garbage. Scanning an entire volume takes time proportional to filesystem size. Journaling shortens recovery by focusing on unfinished transactions, while a full check remains useful for errors that journaling does not address.

## Other design approaches

Use the same operation to compare them: create `report.txt` with data block `D`, inode `I` pointing to `D`, and directory block `Dir` mapping the name `report.txt` to `I`. The difference is when the filesystem lets the new structure become the version recovery sees.

| Approach | Ordering or publication boundary | If power fails partway through | Main trade-off |
| --- | --- | --- | --- |
| `fsck` after a crash | Blocks are written in place; at mount, the checker scans and repairs metadata relationships | It may repair some detectable metadata inconsistencies; it does not guarantee that `create` has an all-old or all-new outcome | No log is needed before each update; recovery time depends on volume size |
| Redo journal with data and metadata | Write `D`, `I`, and `Dir` to the journal; commit the transaction; then checkpoint to home blocks | Before commit, discard the transaction and keep the old state; after commit, replay can complete checkpointing | Adds log traffic and journal space, in exchange for recovery focused on committed transactions |
| Soft Updates | Write in place while respecting dependencies: `D` must be ready before `I` points to it; the inode must be established before `Dir` publishes the name | The ordering prevents a new pointer from referencing an uninitialized block; a crash may still leave an allocated inode/block with no pathname to it | Avoids a journal for this protection, but the filesystem must track dependencies among structures precisely |
| Copy-on-write (CoW) | Write `D`, `I`, `Dir`, and new parent nodes into free space; publish the new root only after they are ready | Before the new root is published, the old tree remains the entry point; after the root switch is durable, recovery follows the new tree | Does not overwrite the old version, but needs space for the new one and a way to reclaim the old version |

The table shows only the main pointer dependencies; a real filesystem must also order allocation bitmaps, inode state, link counts, and related metadata. It models the approaches in the book, not a detailed description of a current filesystem. CoW needs a root-publication boundary that is made durable by the correct protocol; the label “copy-on-write” alone does not mean every application operation is automatically atomic or durable. A filesystem may combine techniques.

**Backpointer-based consistency** adds a reverse reference to a block; for example, a data block records the inode that owns it. When reading a file, the filesystem can compare the inode's forward pointer with the block's backpointer. If they disagree, it reports an inconsistent structure instead of treating the pointer as trustworthy. This can detect some broken states when accessed, but it does not restore lost contents by itself.

### Optimistic crash consistency: allow writes to proceed, check during recovery

For ordered metadata journaling, the baseline order is `D → JM → JC → M`: write the data block `D`, write metadata to the journal as `JM`, write the commit record `JC`, and then checkpoint metadata to its home location `M`. Flush boundaries protect this order, but reduce the device's ability to schedule several I/Os together. Optimistic crash consistency (OCC) lets the device issue and schedule writes more freely; in return, the filesystem must know when a write has merely been received and when it is actually durable on storage. The OCC research proposes that storage report receipt first, then send a separate durability notification.

With OCC, metadata at its home location must not be checkpointed just because the `JC` write was issued or received. The filesystem waits for durability confirmation for the transaction's required pieces: data `D`, journal metadata `JM`, and commit record `JC`. The commit record carries checksums that let recovery verify both the journal payload and associated data. After a restart, recovery reads transactions in order; if a checksum shows that one transaction is incomplete or out of order, recovery discards that transaction and all later ones instead of replaying metadata that may point to garbage. A valid transaction still has enough journal information to be replayed.

Consider appending block `D5` to a file: the filesystem issues `D5`, `JM` containing the new inode/bitmap state, and `JC` containing checksums. The device may report receipt of `JC` before `D5` is actually durable. If power fails then, receipt does not permit writing `M` to its home location. After reboot, checksums on the surviving blocks determine whether the transaction is complete enough to replay or must be discarded; the filesystem does not infer durability from the order in which write acknowledgements arrived. Checkpointing and journal reclamation also respect transaction order: a journal record can be reused only after its corresponding checkpoint is durable.

Overwriting an existing block needs another mechanism. If an in-place data write is issued and the transaction is later rejected by its checksum, the old contents may already have been overwritten with no correct copy left to restore. OptFS therefore **selectively data-journals** overwritten blocks: it writes the new version as `JD` to the journal with `JM` and `JC`, then checkpoints data and metadata only after those journal writes are confirmed durable. This preserves in-place layout and locality without turning every overwrite into copy-on-write, but it adds journal traffic for overwrite cases. OCC also delays reallocation of a freed block until the old free operation is confirmed durable; reusing it too early could let a surviving old pointer refer to a new file's data after a crash.

The scope of this example matters: the paper presents OptFS, a prototype based on Linux 3.2 ext4, and requires a storage interface with asynchronous durability notifications. `osync()` (ordering with durability allowed later) and `dsync()` (ordering plus immediate durability) are primitives proposed by the paper, not universal POSIX APIs or guarantees about current ext4. OCC illustrates that ordering and durability can be separated as design requirements; applications that need immediate durability still pay for the appropriate flush.

**Check yourself:** The filesystem has issued `D5`, `JM`, and `JC`; the device reports that it received all three but has not sent durability notifications. May the new inode/bitmap state be checkpointed to `M`? What does recovery check after a crash?

**Answer:** Not yet. Receipt does not prove that the blocks are durable. After a crash, recovery checks the commit record and the checksums for the payload and associated data in transaction order. If a checksum does not match or the transaction is incomplete, it discards that transaction and later ones; if the surviving data forms a valid transaction, recovery can replay it from the journal. This is post-crash validation, not an assumption that every write completed in issue order.

**Check yourself:** Power fails after `D` and `I` are durable but before `Dir` is written. Under Soft Updates, what state could remain? Under the CoW model above, why can the old tree remain the starting point? **Hint:** track which blocks have been published by a pointer, not only which blocks have been written.

**Answer:** Soft Updates may leave `D` and `I` allocated without a `report.txt` name pointing to `I`; these are orphaned resources to detect/reclaim, not a file fully published to the user. In the CoW model, `Dir` and the new root have not been published, so the path from the old root does not reach the new blocks. After the crash, the old root remains the starting point; the new blocks are not treated as a committed update.

Some filesystems journal all data; others journal metadata only or use copy-on-write trees. Journaling mode and write ordering affect semantics and performance. The word “journal” alone does not mean every file's content is always preserved.

## Ordering and flushes

Correct transactions depend on the filesystem and device preserving required write order. Write barriers, flushes, and force unit access relate to ordering and durability. A device cache can mean data has not reached the medium even when the OS believes an operation completed, unless the right mechanism is used.

This boundary spans the application, filesystem, block layer, driver, and device. Durability is an end-to-end property, not just one function call.

## Atomic rename and file-update patterns

A common pattern writes contents to a temporary file, syncs the file, renames it to its final location, and syncs the directory according to required semantics. Rename within one filesystem is commonly atomic as an observable name change, but does not by itself make contents durable if flushes are omitted.

The exact pattern depends on OS, filesystem, and application requirements. Important data needs a documented protocol and crash/recovery testing.

## Summary

- A file operation can update several blocks; a crash between writes can leave them inconsistent.
- Data blocks, inodes, and allocation bitmaps can disagree after a partial update.
- Journaling records updates for recovery, but its data guarantees depend on what the filesystem journals.
- Redo journaling commits a transaction before checkpointing; recovery replays only committed transactions.
- Journals can batch transactions and reuse log space circularly; ordered mode writes data before committing metadata.
- Revoke records prevent recovery from replaying stale data after a block has been reused.
- `fsck` reconstructs or checks metadata, but requires a broad scan and cannot restore lost file contents.
- Soft Updates preserve consistency through write ordering; copy-on-write writes a new version before switching the root.
- Journal recovery can scan the log instead of the full volume; backpointers check reference relationships, while OCC uses durability notifications, checksums, and selective journaling to handle out-of-order writes.
- A successful `write()` does not prove durability; use synchronization primitives that match the required guarantee.
- Ordering and flush behavior must hold across the filesystem, driver, and device.
- Atomic rename changes a name atomically but does not by itself make file contents durable.

## Check your understanding

**Does filesystem journaling guarantee that all application data survives power loss?** Not necessarily; many modes journal metadata only.

**Does `fsync` on a file always guarantee its new name survives a crash?** A directory sync may also be required under the system's semantics.

**Does atomic rename alone make a file update durable?** No. The file and relevant directory may need synchronization.

**The bitmap says block 5 is free, but a valid inode points to it; which should the checker trust?** In this chapter's fsck model, it rebuilds the bitmap from inode and indirect-block references, so it keeps block 5 allocated. But repairing the bitmap does not prove the contents are correct if the inode pointer itself is wrong.

## Sources checked

[OSTEP, Crash Consistency: FSCK and Journaling](https://pages.cs.wisc.edu/~remzi/OSTEP/file-journaling.pdf), §42.1–42.5, supplied PDF pages 508–525, chapter-local pages 1–18. Figures 42.1–42.2 show required ordering among journal payload, data, commit, and checkpoint. The table is reasoned from the protocol, not a crash experiment on a particular filesystem.

[Chidambaram et al., “Optimistic Crash Consistency,” SOSP 2013](https://research.cs.wisc.edu/adsl/Publications/optfs-sosp13.pdf), introduction, §§4.1–4.4, and §7. This additional source explains receipt versus durability notifications, checksum-based recovery, delayed checkpointing/journal reuse, block reuse, selective data journaling, and the ordering/durability primitives. Its results and APIs belong to the OptFS prototype and should not be generalized to current Linux ext4 behavior.

## Read next

For integrity checks, recovery, snapshots, and backups, see [Filesystem integrity and recovery](/en/notes/operating-system/filesystem-integrity-and-recovery/).
