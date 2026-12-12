---
title: "fsync, rename, and Safe File Updates"
category: "Operating System"
tags: ["operating-system", "filesystem", "durability"]
description: "Distinguish atomic rename from durability, then build a crash-aware update procedure using a temporary file and directory synchronization."
updated: 2026-10-28
translationKey: "operating-system/filesystem-fsync-rename-atomicity"
sources:
  - title: "Linux man-pages: fsync(2)"
    url: "https://man7.org/linux/man-pages/man2/fsync.2.html"
  - title: "Linux man-pages: rename(2)"
    url: "https://man7.org/linux/man-pages/man2/rename.2.html"
---

An application may need to replace a configuration file without letting readers see partially written content. Writing directly to the old file can leave partial state if the process crashes. Creating a temporary file on the same filesystem and renaming it commonly makes the name change atomic, but atomicity does not mean the data is durable after power loss.

## An update procedure

1. Create a uniquely named temporary file in the destination directory. Both names must be on the same filesystem; if they are on different filesystems, `rename` usually fails with `EXDEV` instead of silently becoming an atomic copy.
2. Write the complete contents, handle a `write` that transfers only part of the buffer, set metadata that must be preserved such as permissions, and check for errors.
3. Call `fsync` on the temporary file's FD. This requests that the file's data and metadata reach the storage device; continue only after checking the return value.
4. Rename the temporary file over the destination and check for errors. When replacing an existing destination, lookup of the destination name changes atomically: another process does not see a window in which that name is missing.
5. Open the directory containing the destination and call `fsync` on its FD to request durable storage of the name change. Syncing the file does not by itself make the directory entry durable; see [`fsync(2)`](https://man7.org/linux/man-pages/man2/fsync.2.html).

If the temporary file is in another directory on the same filesystem, rename may still be atomic, but both source and destination directories change; sync both when the contract requires the new name to be durable. `rename` leaves other hard links to the old inode unchanged, and an FD opened before the rename still refers to the old object; a process that opens the pathname afterward gets the new object.

Durability details depend on the filesystem, mount options, kernel, device cache, and whether the hardware honors flush requests. `fdatasync` may be enough when metadata does not affect whether the data can be read back; choose according to the application's contract. `fsync` and `rename` can fail, so a procedure is not complete just because the calls were made.

## Atomicity differs from durability

Atomic rename ensures that name lookup observes the state before or after replacement, rather than a moment when the destination name is missing. This is namespace atomicity, not a promise that the new bytes survived power loss. If a crash occurs before the data or directory is synchronized, the post-reboot state still depends on the filesystem and device. Writing multiple files separately does not create an atomic transaction across them.

## Check your understanding

**Does atomic rename mean the contents are certainly durable?** No.

**Should the temporary file be on a different filesystem?** No; cross-filesystem `rename` usually fails with `EXDEV`.

**Is `fsync(file)` always enough to persist the new name?** A directory sync may be needed after the rename.

## Further reading

Journaling protects metadata in different modes but does not replace the application's durability contract.
