---
title: "Backup, Restore, and Filesystem Checks"
category: "Operating System"
tags: ["operating-system", "filesystem", "backup"]
description: "Distinguish consistency checks from backups, make copies independent, and verify that restoration works."
updated: 2026-10-28
translationKey: "operating-system/backup-restore-and-filesystem-checks"
---

A filesystem check repairs some structural inconsistencies; it does not recover a deleted file or data that has been overwritten. A backup preserves a copy for recovery after device failure, operator error, or a security incident. These practices address different risks.

## Journal recovery and `fsck` work at different layers

A journal helps a filesystem recover a set of metadata changes that were only partly written when power failed or the system crashed. On the next mount, ext3/ext4 with a journal normally replays committed transactions; a deeper checker is needed when the superblock indicates that more checking is required. A journal does not verify every file-data block or undo a deletion or overwrite.

`fsck` is a dispatcher that calls the checker for the filesystem type; for ext2/3/4, that checker is `e2fsck`. A check can compare inodes, blocks, sizes, directory entries, directory-tree connectivity, references to inodes, and block-group summaries. If an inode is found but cannot be connected to its original path, the checker may place it in `lost+found` under a numeric name. This can preserve recoverable content; it does not restore the original name and location. [fsck(8)](https://man7.org/linux/man-pages/man8/fsck.8.html) is the frontend; [e2fsck(8)](https://man7.org/linux/man-pages/man8/e2fsck.8.html) explains the ext checker.

## A workflow for checking an ext filesystem

1. **Identify the target and cause.** Use `lsblk -f`, `findmnt`, and kernel logs to distinguish filesystem damage from a device, cable, controller, or power problem. If reads or writes are failing, prioritize creating a recovery copy from the source before attempting repairs on the only copy.
2. **Stop writers and take the filesystem offline.** Do not run a checker on a filesystem mounted read-write; for the root filesystem, boot a rescue/live environment so the device can be unmounted. Even `e2fsck -n` can produce invalid results while the filesystem is mounted.
3. **Inspect without repairing.** On an unmounted filesystem, `sudo e2fsck -fn /dev/DEVICE` forces a check and answers “no” to proposed repairs. This is an inspection step; verify the partition or volume before substituting it for `/dev/DEVICE`.
4. **Choose repairs deliberately.** `sudo e2fsck -p /dev/DEVICE` automatically fixes issues the checker considers safe and stops when an administrator must decide. Read its messages and exit status; remaining errors are a reason to investigate, not to rerun with a mode that accepts every change. Repair writes data, so preserve a copy when the contents matter.
5. **Mount carefully and verify the data.** Review logs, recovered files, permissions, and application behavior before returning the storage to its workload. Content recovered to `lost+found` may need manual identification.

Do not run a repair checker on a mounted filesystem “just to see what happens.” `-n` is a narrow exception that avoids writes, but the `e2fsck` documentation still says results on a mounted filesystem are invalid. If the primary superblock is damaged, backup-superblock locations depend on block size, blocks per group, and layout; use only a location derived from the original configuration. `mke2fs -n` can list expected locations only when its parameters match the original filesystem. Do not run `mkfs` to “repair” a filesystem containing data.

## Backups that can be restored

Backups should be independent of the failure domain, have retention and versioning, restrict write access, and include an offline or immutable copy where appropriate. A snapshot on the same device helps with quick rollback but does not protect against device failure or an attacker who can delete the snapshot.

A restore test checks the procedure, keys, metadata, permissions, and recovery time. A backup that has never been restored only proves that data was written somewhere; it does not prove that the data can be used again.

## Check your understanding

**Does a journal replace a backup?** No.

**Can a snapshot on the same storage survive that storage failing?** No.

**Does a successful backup job prove a restore will succeed?** No.

## Further reading

Crash consistency explains filesystem recovery; application consistency may also require coordination across files and databases.
