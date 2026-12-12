---
title: "Inodes, Blocks, and Why a Filesystem Runs Out of Space"
category: "Operating System"
tags: ["operating-system", "filesystem", "storage"]
description: "Diagnose a filesystem that is out of blocks or inodes, or whose space is held by deleted files that remain open."
updated: 2026-10-28
translationKey: "operating-system/filesystem-inodes-df-space"
---

A filesystem manages both data blocks and metadata such as inodes. Free byte capacity and free inode count are independent resources. A system may be unable to create a file even when `df -h` shows free space if the filesystem has run out of inodes.

## Blocks and inodes

`df -h` reports block capacity; `df -i` reports inode capacity. Many small files consume many inodes even when their total size is small. Directory trees and metadata also use blocks. `du` walks files that still have paths; `df` reflects blocks allocated by the filesystem.

## Read the counters before cleaning up

```sh
findmnt --target /var/log
df -hT /var/log
df -i /var/log
du -xhd1 /var/log
```

`findmnt` identifies the filesystem containing `/var/log`; `df` measures that whole filesystem, while `du` adds up the paths it can walk. `-x` keeps the walk on one filesystem so a nested mount is not accidentally counted; `-d1` reports one-level directory totals. If the filesystem is nearly out of blocks but `du` finds no matching large directory, inspect inode use, reserved blocks, quotas, metadata, and deleted files that remain open. If blocks remain but `df -i` is near 100%, look for trees containing very many small files.

These commands do not measure the same set in two different ways. `df` includes metadata and blocks allocated by the filesystem; `du` sees files that remain reachable through paths. A `du` result is also a walk at one point in time, so files being created or removed can change the sum. GNU `df` cannot report the capacity of an unmounted filesystem. [GNU df(1)](https://man7.org/linux/man-pages/man1/df.1.html) and [GNU du](https://www.gnu.org/software/coreutils/manual/html_node/du-invocation.html) describe these two views.

## Deleted files that still consume space

Unlinking removes the directory entry, but if a process still has the file descriptor open, its inode and data remain until that descriptor closes. As a result, `df` can report more used space than `du`. `lsof +L1` can find some deleted-but-open files; restart or rotate files correctly so the process closes its descriptor.

## Quotas and reserved blocks

Quotas can limit a user, group, or project before the entire filesystem is full. Some filesystems reserve capacity for root or internal operations. Check quotas, mounts, inode usage, and open files before deleting data at random.

## Check your understanding

**Must `du` and `df` always show the same amount?** No.

**Does running out of inodes mean all data blocks are full?** No.

**Does deleting a large file that is still open immediately free its space?** No.

## Further reading

A directory entry points to an inode; the hard-link count determines when its data can be reclaimed.
