---
title: "VFS, path lookup, and open-file state"
category: "Operating System"
tags: ["linux", "filesystem", "vfs", "file descriptor"]
description: "Follow a pathname through dentries/inodes to an open-file description and distinguish namespace caches from disk data."
sources:
  - title: "Linux man-pages: open(2) and read(2)"
    url: "https://man7.org/linux/man-pages/man2/open.2.html"
  - title: "Linux man-pages: path_resolution(7)"
    url: "https://man7.org/linux/man-pages/man7/path_resolution.7.html"
  - title: "Linux man-pages: lseek(2)"
    url: "https://man7.org/linux/man-pages/man2/lseek.2.html"
updated: 2026-10-29
translationKey: "operating-system/vfs-path-resolution-and-open-file"
---

Linux supports many filesystems through the Virtual Filesystem (VFS), an interface layer that lets system calls such as `open`, `read`, and `stat` work with ext4, XFS, NFS, procfs, and others. VFS provides common objects and operations; each filesystem implements its own semantics.

Conceptually, a file is a sequence of bytes with a low-level identity, commonly associated with an inode. A directory maps readable names to underlying objects. A name such as `report.txt` is just a convention; the filesystem usually does not check whether the extension matches the contents. Unix uses one name tree to access many resource types, but a name in the namespace does not mean every object behind it is disk data.

Not every filesystem reads from disk. `procfs`, `sysfs`, and `devpts` are special filesystems that expose kernel or device interfaces in the pathname tree. FUSE lets a filesystem be implemented in user space through a kernel interface, useful when all logic need not live in the kernel. VFS provides a common access API, but does not make every filesystem's latency, durability, or ownership behavior identical.

## Path lookup

The kernel starts at the root or current working directory and looks up each component. The dentry cache stores name-to-directory relationships to speed lookup; the inode cache stores object metadata. A cache miss may require filesystem, device, or network work. Permissions are checked along the path using credentials.

A symbolic link continues lookup through its target; a mount point enters another filesystem. A mount namespace can make the same path appear differently in different processes.

## File descriptors and open-file descriptions

Each process has a descriptor table; an FD is a small integer handle. The descriptor references a kernel **open-file description** containing flags and file offset, then an inode/file operation. `dup` or `fork` can share the open-file description, so two FDs can share one offset.

`pread`/`pwrite` use an explicit offset and avoid changing a shared sequential offset like `read`/`write`. Descriptor inheritance and close-on-exec affect child processes.

## Open, read, write, and close in one example

With `open("foo", O_CREAT | O_WRONLY | O_TRUNC, 0644)`, a program requests creation if the file is absent, write access, and truncation if it already exists. The final permissions are also affected by `umask`. `open` returns an FD for later operations on that object: the pathname finds the file when it is opened, while the FD is the handle used afterward.

You can inspect a reader with `strace -e trace=openat,read,write,close cat foo`. A simple trace often looks like this:

```text
openat(..., "foo", O_RDONLY) = 3
read(3, "hello\n", 4096) = 6
write(1, "hello\n", 6) = 6
read(3, "", 4096) = 0
close(3) = 0
```

`cat` gets bytes from FD `3` and writes them to FD `1`, standard output. `read` reports how many bytes it actually read; it does not promise to fill the buffer. Code that processes a large file or stream must loop until it has enough data, reaches EOF (`0`), or sees an error (`-1`). The syscall name in a trace can vary by operating system, library, and version; modern Linux commonly shows `openat`, while the book illustrates `open`.

After reading or writing `n` bytes, the sequential offset normally advances by `n`. `lseek(fd, x, SEEK_SET)` sets it to `x`; `SEEK_CUR` is relative to the current offset, and `SEEK_END` is relative to the file's end. This call changes offset state in the kernel; it does not itself read a disk, submit I/O, or move an HDD head.

Sequential `read`/`write` usually update the current offset. On seekable descriptors such as regular files, `lseek` changes the offset in the open-file state; it does not move a disk head or issue I/O by itself. Pipes, FIFOs, and sockets have no random-access offset, so `lseek` fails with `ESPIPE` on Linux ([lseek(2)](https://man7.org/linux/man-pages/man2/lseek.2.html)). A later read/write may cause an HDD seek depending on the actual block location. On Linux, `strace` can show syscall names, arguments, and return codes, linking application API behavior to the kernel path.

## Chapter 39 exercise: four tools over the same file model

The Chapter 39 homework (PDF p. 477) asks for `stat`, a directory lister, `tail -n`, and a recursive search tool. Each exercise uses the same idea: choose the right API to move from a name to an object, then read metadata or contents without confusing a directory entry, inode, file descriptor, and file data.

### 1. `stat`: ask the filesystem for metadata

Call `stat(path, &st)` and print useful fields: file type and permissions from `st_mode`, byte size from `st_size`, hard-link count from `st_nlink`, owner/group IDs from `st_uid`/`st_gid`, and modification time. On Linux, `st_blocks` counts allocated 512-byte units; it need not equal `st_size / 512`, because a sparse file can contain unallocated regions and a filesystem may allocate in larger units. See [stat(2)](https://man7.org/linux/man-pages/man2/stat.2.html) and [inode(7)](https://man7.org/linux/man-pages/man7/inode.7.html).

`stat` follows a symbolic link to its target; `lstat` reports the link itself. A directory lister should decide whether it is describing the link or its target. A regular file's link count usually increases when another hard link is created. In the familiar Unix model, a directory's link count is usually `2 + its number of immediate subdirectories`; see [directory link count](/en/notes/operating-system/directories-pathnames-and-hard-links/). Adding or removing a regular file does not normally change its parent's link count; creating or removing a child directory usually changes it by one. This is common behavior, not a guarantee for every filesystem.

### 2. `myls`: read names first, then request metadata

If no path is supplied, get the current working directory with `getcwd`. Otherwise call `opendir(path)`, loop over `readdir` results, and call `stat` or `lstat` for each entry when `-l` is requested. Use `st_mode` to format permissions and file type. `st_uid` and `st_gid` are IDs; displaying account names requires looking them up in the user/group databases.

`readdir` returns `NULL` both at end-of-stream and on error. On Linux/POSIX, set `errno = 0` before the call; if it returns `NULL`, check errno to distinguish the cases. Its returned pointer may be overwritten by the next call, so print or copy `d_name` before reading another entry. The order of entries is not guaranteed to be sorted. `d_type` is only a hint on some filesystems; if it is `DT_UNKNOWN`, get the type from `stat`/`lstat`. See [readdir(3)](https://man7.org/linux/man-pages/man3/readdir.3.html).

If a file is removed or renamed between `readdir` and `stat`, the metadata lookup may fail. A useful `myls` reports that entry's error and continues listing the rest. To reduce pathname races, a more robust Linux implementation can keep the directory FD and call `fstatat(dirfd, name, ...)`; this extends the basic exercise.

### 3. `tail -n`: find the boundary from the end

Reading the whole file into memory makes memory use grow with file size. For a seekable regular file, get its length with `fstat`, place the offset at EOF, and read blocks backward. Scan each block from the end and count newline bytes. Once enough boundaries have been found, save the starting offset, seek there, and copy the remaining bytes to stdout in normal order. This uses roughly one block of working memory, plus the output buffer.

Handle the final newline carefully. If the file ends in `\n`, that byte terminates the final line; it does not create an additional empty line. To return `n` lines, find `n+1` newlines. If there is no final newline, find `n` newline separators. If the scan reaches the beginning before finding enough, print the whole file. `n = 0` prints nothing; an empty file also returns immediately. Scanning for the newline byte works for UTF-8 because newline is byte `0x0a`; do not count Unicode characters as line boundaries.

`read` may return fewer bytes than requested, so the loop must use the actual byte count and handle `EINTR`/errors; see [read(2)](https://man7.org/linux/man-pages/man2/read.2.html). `lseek(fd, 0, SEEK_END)` positions the offset at EOF, but pipes and sockets cannot be seeked; see [lseek(2)](https://man7.org/linux/man-pages/man2/lseek.2.html). `pread` can read a known block offset without changing the open-file description's shared offset; see [pread(2)](https://man7.org/linux/man-pages/man2/pread.2.html).

```text
if n == 0: return
end = file_size
need = n + (last_byte_is_newline ? 1 : 0)
while end > 0 and newline_count < need:
    start = max(0, end - block_size)
    block = read_at(start, end - start)
    scan block backward and count '\n'
    end = start
copy file bytes from the saved start position to EOF
```

A short file may still require reading nearly all of its bytes. The benefit appears when the suffix is small compared with the file and the needed newline is near the end. For non-seekable input, use another approach, such as retaining the last `n` lines in a ring buffer while reading forward.

### 4. Search a directory tree like `find`

Start at the supplied path, or at the current directory if none is given. Walk depth-first: open a directory, read its entries, skip `.` and `..`, print each child name, and recurse into entries that are directories. Close every directory stream so the traversal does not exhaust file descriptors. `readdir` does not guarantee order; if stable output matters, collect and sort names separately.

Do not follow symlinks to directories by default. A `stat` call may make a symlink look like its target; use `lstat` or `fstatat(..., AT_SYMLINK_NOFOLLOW)` to recognize the link and avoid loops. If the tool offers a follow-links mode, detect directories already visited, usually by `(device, inode)`, because a symlink can create a cycle or point back to an ancestor. Whether to cross mount points should also be an explicit choice.

A real traversal must handle permission errors, entries disappearing between name lookup and metadata lookup, long paths, directories changing during the run, and I/O errors in one branch. Reporting an error for that path and continuing elsewhere is often more useful than stopping the entire search. Even when `fstatat`/`openat` anchor operations to a directory FD and reduce pathname races, a changing filesystem is not a consistent snapshot.

These exercises reinforce the API boundaries: a directory stream yields names; `stat` supplies metadata; a file descriptor refers to open-file state; and `read` returns bytes at an offset. The layers connect, but they are not the same object.

## VFS does not erase semantic differences

Network filesystems, procfs, and local disks can all be opened with `open`, but their latency, locking, durability, and error behavior differ. A common API improves portability in some ways; it does not make every file behave identically.

## Summary

- VFS provides a common interface to many filesystems.
- Dentry/inode caches speed path lookup and metadata access.
- An FD indexes a process table; the open-file description holds offset and flags.
- Directories map user-visible names to objects; file extensions are conventions.
- `dup`/`fork` can share an offset; `pread`/`pwrite` avoid a shared sequential offset.
- `lseek` changes a kernel-side logical offset, not necessarily a disk seek or immediate I/O.
- `read` reports the number of bytes actually returned; `0` means EOF, while a short read is not necessarily an error.
- The same syscall can have different latency and durability across filesystems.

## Check your understanding

**Does FD 5 refer to the same file in every process?** No. The number is meaningful only in one process's descriptor table.

**Do two descriptors after `dup` always have independent offsets?** No. They commonly share an open-file description.

**Does VFS make NFS behave like a local drive?** No. Remote semantics remain.

**Does `readdir` returning `NULL` mean the stream ended?** Not necessarily. It also returns `NULL` on error; check `errno` to distinguish them.

**If a file ends with a newline, how many newlines must `tail -n 2` find?** Three: the final newline terminates the last line, and the two earlier separators define the start of the two-line suffix.

**Can recursive search always follow symlinks?** No. A symlink can point to a directory already visited and create a cycle; do not follow by default, or track visited device/inode pairs.

## Read next

The kernel caches file data in the page cache; buffered and direct I/O take different paths.
