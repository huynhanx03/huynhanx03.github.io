---
title: "Directories, pathnames, hard links, and symbolic links"
category: "Operating System"
tags: ["operating-system", "filesystem", "inode"]
description: "Understand directories as mappings from names to inodes, distinguish hard links from symlinks, and follow paths across mount points."
updated: 2026-10-28
translationKey: "operating-system/directories-pathnames-and-hard-links"
sources:
  - title: "Linux man-pages: readdir(3)"
    url: "https://man7.org/linux/man-pages/man3/readdir.3.html"
  - title: "Linux man-pages: path_resolution(7)"
    url: "https://man7.org/linux/man-pages/man7/path_resolution.7.html"
  - title: "Linux man-pages: link(2)"
    url: "https://man7.org/linux/man-pages/man2/link.2.html"
  - title: "Linux man-pages: unlink(2)"
    url: "https://man7.org/linux/man-pages/man2/unlink.2.html"
  - title: "Linux man-pages: symlink(2)"
    url: "https://man7.org/linux/man-pages/man2/symlink.2.html"
  - title: "Linux man-pages: mount(2)"
    url: "https://man7.org/linux/man-pages/man2/mount.2.html"
  - title: "e2fsprogs: ext4(5)"
    url: "https://man7.org/linux/man-pages/man5/ext4.5.html"
  - title: "Linux kernel documentation: ext4 high-level design"
    url: "https://docs.kernel.org/filesystems/ext4/overview.html"
  - title: "e2fsprogs: e2fsck(8)"
    url: "https://man7.org/linux/man-pages/man8/e2fsck.8.html"
  - title: "util-linux: fsck(8)"
    url: "https://man7.org/linux/man-pages/man8/fsck.8.html"
  - title: "e2fsprogs: mklost+found(8)"
    url: "https://man7.org/linux/man-pages/man8/mklost%2Bfound.8.html"
---

On Unix-like systems, a filename is not the file itself. A directory is a data structure that maps names to inodes; an inode holds metadata and references to content or storage structures. Multiple names can refer to the same inode.

Applications read directories through dedicated interfaces such as `opendir` and `readdir`, rather than writing arbitrary bytes to a directory as if it were an ordinary file. An entry usually provides a name and inode number; to learn full permissions, ownership, or size, a program makes another call such as `stat`. In the familiar Unix representation, `.` refers to the directory itself and `..` to its parent; at the root, `..` leads back to the root. Linux path resolution also gives these names their conventional meanings when a filesystem does not physically store the entries. That is why `rmdir` removes only empty directories, while `mkdir` creates a new one.

## Reading, creating, and removing directories

A directory-listing program opens a stream with `opendir(path)`, calls `readdir` repeatedly until there are no more entries, and then calls `closedir`. Each result gives a name and a small amount of information such as an inode number; it is not a complete description of the file. `readdir` returns `NULL` at end-of-directory or on error, so a program must distinguish the two; its returned storage may also be overwritten by the next call. To print permissions, ownership, or size as `ls -l` does, the program makes another call such as `stat` for each entry. On Linux, `d_type` can help identify an entry without `stat`, but a filesystem may return `DT_UNKNOWN`, so general-purpose code must handle that case.

Do not treat a directory like a text file and write arbitrary entries into it. The filesystem keeps this structure consistent and updates it through operations that create, rename, or remove entries. `rmdir` accepts only an empty directory: child entries must be removed first. Recursive deletion therefore walks the tree, unlinks files, and then removes directories one by one; `rm -rf` is a sequence of operations that can destroy a large amount of data when run from the wrong location.

### Trace `/dir_1/file_2` from Its Name to Its Data

A path with several components must be looked up one at a time. In the book's example, the root starts at inode `2`; the root directory's data maps the name `dir_1` to inode `12`. The kernel reads inode `12` to confirm it is a directory, then looks for `file_2` in its directory data; that entry points to inode `14`. Finally, inode `14` provides the file's metadata and data location. A directory does not contain `file_2`'s contents: it connects a name to an inode, and the inode connects the file to its data.

In the same diagram, `dir_1/file_3` and `dir_2/file_5` both refer to inode `15`. The second name therefore does not copy the inode or contents: it adds a directory entry and increments the link count. These inode numbers belong to the book's example; a real filesystem has different values.

## Hard links

A hard link is another directory entry that refers to the same inode. The names share the inode's content and metadata; neither name is a special "original." Removing one name removes only one link. The data can be reclaimed when the link count reaches zero and no process still has the file open.

For example, `file` starts with a link count of 1. After `ln file file2` and `ln file2 file3`, all three names refer to one inode, so `stat` reports 1 → 2 → 3 links. `rm file` only reduces the count to 2; `file2` and `file3` still open the same contents. The filesystem can reclaim the inode and blocks only after the final name is removed and no process holds an open FD. Link count tracks directory names; it does not count open FDs.

Hard links generally cannot cross filesystems because an inode has meaning only within its filesystem. Many filesystems also prohibit hard links to directories to avoid cycles in the directory tree.

## A directory's link count

Do not apply the regular-file example of link counting to a directory without adjustment. In the familiar Unix model, a directory's `st_nlink` is usually `2 + its number of immediate subdirectories`: its `.` entry refers to itself, one entry in its parent refers to it (for the root, `..` refers back to the root), and each child directory has a `..` entry that refers to its parent. Thus a root with two child directories commonly has a link count of 4.

When comparing the book's VSFS diagram on page 112 with its explanation on page 114, one detail needs correction: Figure 4-10 does not draw the root's `..` entry, even though the link count of 4 includes it. The superblock helps the filesystem locate the root inode; that reference is not a directory entry and does not add to the link count. Page 114 also simplifies the case where the count reaches 0: on Linux, if a process still has the file open, the inode and data remain until the last open reference is closed. A link count of 0 means no directory name refers to the file, not necessarily that the file object has been reclaimed.

This is the common Unix/ext4 model, not a formula every filesystem must use. ext4 can also use `st_nlink = 1` to indicate that a directory's link count is no longer represented exactly after the supported threshold is exceeded.

## Symbolic links

A symbolic link is a special file whose contents are the target pathname. `stat` follows the target, while `lstat` describes the symlink itself; the symlink's size usually reflects the bytes in its stored pathname, not the target file's size. It can cross filesystem boundaries and point to a directory, but the target can be removed or renamed, leaving a dangling link. `ln -s target link` creates a symlink; `readlink` shows the pathname it stores. A relative path in a symlink is interpreted relative to the directory containing that symlink.

## Pathnames and mounts

An absolute path starts at `/`; a relative path is interpreted from the process's current working directory. The kernel walks each component from that starting point, and search (`x`) permission on parent directories determines whether traversal is allowed. In the chapter's tree, `/foo/bar.txt` and `/bar/foo/bar.txt` are different files: the final names match, but their parent directories differ.

`stat` reports inode metadata; `lstat` reports the symlink itself rather than following it; `findmnt` identifies the mount containing a path. Different paths can refer to the same inode; comparing device and inode numbers helps identify hard links.

`unlink` removes a name from a directory and decrements the link count. The count tracks directory entries that refer to the inode; it does not count open file descriptors. The file is reclaimed only when it has no hard links and no remaining open references. `rm` uses unlink for files; it does not remove a directory tree with one system call.

## Mounting multiple filesystems into one name tree

`mkfs` creates filesystem structures on a device or partition. `mount` attaches that filesystem at a mount point, making its root appear at that location. For example, after mounting `/dev/sda1` at `/home/users`, paths such as `/home/users/a` and `/home/users/b` enter the newly attached filesystem. Entries that were already in the mount-point directory are hidden while the mount is active, not deleted; they become visible again after unmounting.

One name tree can combine disk filesystems, `procfs` views of process information, memory-backed `tmpfs`, and network filesystems. A pathname therefore gives a uniform way to name resources, but it does not imply that the underlying filesystems have the same latency, durability, or implementation.

## Inodes, Data Blocks, and the Allocation Bitmap

A traditional filesystem can be understood as two parts: **a pool of data blocks** and **metadata that manages the pool**. An inode describes a file and tells the system where to find its contents; a directory connects a pathname to an inode. One simple way to track free blocks is a **block bitmap**: each bit corresponds to one block, with `0` meaning free and `1` meaning allocated. This is a model for understanding the invariant; modern filesystems may also use extents, block groups, index trees, and other metadata.

Suppose inode `42` needs another block. The filesystem must record that block `900` belongs to the file and mark it as allocated. These records must agree: if the inode points to a block that the bitmap still calls free, another file may be given the same block; if the bitmap says a block is allocated but no file refers to it, space is held without a useful filename. A directory entry that points to an invalid inode or an incorrect link count is another mismatch between metadata structures.

### Why Must a Filesystem Checker Walk the Data Structure?

After a crash or write error, records on disk may no longer agree. In the book's model, a checker walks directories and inodes, recomputes link counts and the blocks files still reference, and compares those results with the saved allocation metadata. An inode with recoverable data that is no longer reachable from the name tree may be reconnected under `lost+found`; its original name may be gone.

This repairs **verifiable structure**; it does not reconstruct application contents that were overwritten or infer which file the user intended to save. `fsck` is also a frontend that invokes a checker specific to each filesystem. For ext2/3/4, `e2fsck` normally replays committed journal transactions first; run checks offline and follow the filesystem-specific guidance, because results from checking a mounted filesystem are not valid. Journal recovery, fsck, and backups therefore answer different questions: replaying metadata transactions, finding and repairing structural inconsistencies, and restoring a copy of the contents. The [ext4 documentation](https://docs.kernel.org/filesystems/ext4/overview.html), [`fsck(8)`](https://man7.org/linux/man-pages/man8/fsck.8.html), [`e2fsck(8)`](https://man7.org/linux/man-pages/man8/e2fsck.8.html), and [`mklost+found(8)`](https://man7.org/linux/man-pages/man8/mklost%2Bfound.8.html) describe these boundaries.

## Check your understanding

**Does removing one hard link immediately delete the data?** Only if no directory links remain and no process has the file open.

**Does a symlink contain the target inode?** No. It contains a pathname.

**Is `x` on a directory the same as execute permission on a file?** For a directory, it permits search and traversal.

**Why does `rmdir` reject a directory that still contains files?** Its entries must be removed before the directory can be deleted as empty.

**The bitmap says block `900` is free, but an inode still points to it. What is the direct risk?** The allocator may give that same block to another file, causing both files to write to one region. A checker can detect the mismatch, but it cannot know which application contents were correct.

## Read next

The kernel resolves a pathname to an inode through the VFS, mount namespace, permissions, and path caches.
