---
title: "Journaling Modes: Data, Ordered, and Writeback"
category: "Operating System"
tags: ["filesystem", "journaling", "ext4", "crash consistency"]
description: "Compare common journaling levels and understand how write ordering affects file data after a crash."
updated: 2026-10-28
translationKey: "operating-system/filesystem-journaling-modes"
---

Creating or replacing a file can change at least two kinds of state: **data blocks** hold its bytes, while **metadata** records the inode, size, block locations, and directory entry. A journal helps the filesystem recover metadata changes as transactions. But “metadata is journaled” and “every new application byte is durable” are different claims.

To compare the modes, consider a new file `/docs/report`: its contents live in block `D`, while metadata `M` makes the inode and name lead to `D`. The modes below are ext4's Linux `data=` choices. Current kernel documentation describes `data=ordered` as the default, but a machine's effective mount configuration still needs to be checked.

| Mode | Does file data go through the journal? | Main ordering rule | What a crash can leave | Trade-off |
| --- | --- | --- | --- | --- |
| `data=writeback` | No | It does not require `D` to reach the filesystem before the metadata transaction commits | `M` may be recovered while `D` has not been written; a recent file can expose old or incorrect bytes | Fewest data-ordering constraints of the three modes |
| `data=ordered` | No; the journal holds metadata | Related data blocks are forced to their final filesystem locations before the metadata transaction that refers to them commits | Reduces the risk of new metadata pointing at unwritten data, but does not make every file write durable or atomic | Preserves a key metadata/data ordering with less journal traffic than full data journaling |
| `data=journal` | Yes; both data and metadata | Data is written to the journal first, then to its final location | A committed transaction can be replayed to recover the journaled data as well | Often writes data twice; ext4 disables delayed allocation and `O_DIRECT` in this mode |

## Follow one transaction from the buffer to the journal

In ext4, JBD2 organizes the journal into transactions. A transaction can contain a descriptor pointing to the blocks to write, data/metadata blocks or block-revoke records, and then a **commit block**. The commit block marks a transaction as complete; if the commit record is missing or its checksum does not match, recovery discards that transaction. At the next mount, valid transactions are replayed to their final locations.

Suppose `/docs/report` does not exist yet. The application writes new contents into `D`, and a transaction must update `M` so the name and inode can reach `D`. The order differs by mode:

1. With `data=writeback`, ext4 does not place `D` in the journal or preserve ordering between `D` and `M`. If metadata has been committed but power fails before `D` reaches the device, recovery may restore the filename and size while the data remains old or incorrect.
2. With `data=ordered`, ext4 still journals only metadata, but forces related data blocks to the filesystem before committing the metadata transaction that refers to them. A crash before commit leaves the metadata change unpublished by the journal; after a valid commit, the related data block has been written under the mode's ordering rule.
3. With `data=journal`, both `D` and `M` pass through the journal. The commit marker follows journal-payload writes and flushes required by the protocol. A crash after commit but before checkpointing lets recovery replay the blocks from the journal; a crash before commit leaves the transaction uncommitted, so it is discarded.

Journaling costs extra I/O because a data block may be written to the journal and then again to its final location. Full data journaling trades that extra work for broader recovery coverage. The commit block and flushes matter too: seeing a write finish at one layer does not by itself prove that data passed every cache that could lose power.

## Ordered does not mean application data is durable

`data=ordered` protects a particular ordering relationship between data blocks and a metadata transaction. It does not promise that every `write()` that returned will survive a power loss. `write()` may only have placed bytes in the page cache; an application needs the synchronization protocol required by its goal, often syncing both the file and the directory when creating or replacing a name. An atomic `rename()` in the namespace does not by itself sync every byte and metadata update to the device.

There is another limit: the example above concerns a new data block that metadata is about to reference. Do not infer that ordered mode makes a multi-block overwrite of existing data atomic or preserves every latest byte after a crash. See [crash consistency and journaling](/en/notes/operating-system/crash-consistency-and-journaling/) for crash points, commits, and `fsync` as separate questions.

## Fast commits in ext4

Current Linux kernel documentation describes fast commits for `data=ordered`: instead of writing every metadata block of a transaction through the usual path, ext4 can record the minimal delta needed to reconstruct the changed metadata. Fast commits use an area in the journal. When that area fills, a fast commit cannot be used, or the commit timer expires, ext4 falls back to a full commit. The feature must be enabled when the filesystem is created. This shortens some commit work; it does not turn multiple application files into one transaction or replace an application's `fsync` requirements.

## Choosing and checking a mode

The appropriate mode depends on the workload, crash model, and device behavior. Full data journaling increases writes; writeback relaxes data/metadata ordering; ordered sits between them with a narrower ordering guarantee. No mode can correct a hardware cache that misreports flush completion, replace backups, or ensure a program synchronized at the right time.

To learn what a machine is actually using, inspect the filesystem's effective mount options instead of guessing from the distribution name or `fstab`. Kernel documentation describes ext4 behavior; the actual configuration still depends on the kernel, mount options, and filesystem features.

## Summary

- `data=writeback` journals metadata without ordering data before the metadata commit.
- `data=ordered` journals metadata and writes related data blocks before the metadata commit.
- `data=journal` sends both data and metadata through the journal, at the cost of extra writes.
- JBD2 replays only transactions with valid commits; checksums and flushes are part of that path.
- Ordered mode does not mean `write()` is durable or that every overwrite is atomic.
- An ext4 fast commit records metadata deltas in some cases; it is not an application transaction.

## Check your understanding

**A large-file `write()` returns in `data=ordered`: can we conclude every byte is durable?** No. The mode defines data/metadata ordering; surviving a crash requires the right synchronization protocol.

**A JBD2 transaction has a payload but no valid commit: what does recovery do?** It discards that transaction; a payload alone does not prove it committed.

**Does `data=journal` turn an application's update across multiple files into one transaction?** No. Filesystem journal transactions and application-level transactions have different scopes.

## Further reading

Combine this with [Crash Consistency and Journaling](/en/notes/operating-system/crash-consistency-and-journaling/) and [I/O Durability Contracts](/en/notes/operating-system/io-durability-contracts/).

## Sources checked

[Linux kernel, ext4 — Data Mode](https://docs.kernel.org/7.0/admin-guide/ext4.html#data-mode) describes the three modes and `data=ordered`; [Linux kernel, JBD2 journal](https://docs.kernel.org/filesystems/ext4/journal.html) describes transactions, commit blocks, replay, checksums, and fast commits. These describe the ext4 implementation in current kernel documentation, not a rule for every filesystem.
