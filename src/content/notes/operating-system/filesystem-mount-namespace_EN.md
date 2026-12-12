---
title: "Mount Namespaces and Paths on Linux"
category: "Operating System"
tags: ["linux", "filesystem", "mount namespace", "path"]
description: "Understand how namespaces create separate mount views, how mount propagation carries events, and how to inspect the filesystem a process actually sees."
updated: 2026-10-30
translationKey: "operating-system/filesystem-mount-namespace"
---

Linux resolves paths through a mount tree. A **mount namespace** lets a group of processes see a separate mount structure: the same pathname, such as `/data`, can refer to different contents depending on the process. Creating a namespace does not copy a filesystem or automatically create an independent copy of its data.

Keep three layers distinct: a filesystem contains data; a mount attaches a filesystem or subtree at a point in the pathname tree; a namespace determines which mounts a process can see. A mount can hide the contents already present at its mount point in that view, but it does not delete the hidden contents from the device.

## Which mount namespace does a process use?

Each process belongs to a mount namespace. Multiple processes can refer to the same namespace; `fork` normally inherits the parent namespace, while `unshare` or `clone` can create a new boundary when the caller has sufficient permission. This does not mean that every process has a unique mount tree.

For example, a host shell may see `/app` as a directory on the host filesystem. A process in another namespace may see a separate filesystem mounted at the same `/app` path. The pathname is identical, but the kernel resolves it through the mount tree used by that process. A process root directory and current working directory also affect where relative path lookup starts.

## Bind mounts: the same data through another path

A bind mount exposes a file or directory subtree at another location without copying data. Container runtimes often use this to expose a host directory inside a container. Because both paths can access the same contents, a writable host directory mounted into an untrusted workload may let it modify host data within its effective permissions.

A bind mount also does not automatically guarantee isolation from nested mounts. A recursive flag determines whether existing submounts are included; propagation settings determine whether new mounts cross a namespace boundary. Inspect the whole mount tree instead of checking only the line for the destination.

## Mount propagation: mount events, not file writes

Propagation describes how **changes to mount structure** are communicated between mounts. It does not determine whether file contents are shared or whether writes are copied. If two namespaces refer to the same filesystem or bind mount, they may observe file changes independently of propagation rules.

- `shared`: new mounts in a peer group may propagate to shared mounts in the same group.
- `slave`: receives events from its master but does not send events back to the master.
- `private`: sends and receives no propagation events.
- `unbindable`: behaves like private for propagation and cannot be used as a bind-mount source.

`rprivate`, `rshared`, and `rslave` apply the rule recursively to a subtree. Some runtimes adjust propagation before creating a container; do not infer the effective state from a tool name. Use `findmnt` to inspect it.

## Unmounts, busy mount points, and hidden data

Unmounting can report a busy mount when a process still has a current directory, open file, root directory, or nested mount using that tree. Tools such as `fuser` or `lsof` can help locate holders; then inspect their namespaces, because a process in another namespace may still hold a reference.

A lazy unmount detaches the mount from the visible tree immediately, but the kernel retains resources until the last reference disappears. It does not prove that data has been freed or that the process holding the mount has stopped. If a filesystem is mounted over a directory containing files, the old files are hidden in that namespace; they may reappear after unmounting.

## Inspect the view of the process that matters

Running `findmnt` in the host shell shows the mount tree visible to that shell. To investigate a particular process, inspect `/proc/PID/mountinfo`, its namespace link, and, when appropriate, run a tool inside that mount namespace.

    findmnt -o TARGET,SOURCE,FSTYPE,OPTIONS,PROPAGATION
    cat /proc/PID/mountinfo
    readlink /proc/PID/ns/mnt
    nsenter -t PID -m -- findmnt

The last commands require permission to inspect the process or enter the relevant namespace. Before changing mounts, confirm the correct PID and namespace; a `mount` command in the host shell does not necessarily change a container’s mount tree.

## Check your understanding

**Does creating a mount namespace copy data elsewhere?** No. It creates a separate mount view; filesystems and mounts may still refer to shared underlying objects.

**Does a bind mount always create an independent copy?** No. It exposes the same file or subtree at another path.

**Does `shared` propagation mean file writes are replicated across namespaces?** No. It concerns mount events, not file-content synchronization.

**Does lazy unmount immediately close every open file?** No. It detaches the mount from the visible tree; the kernel keeps live references.

**Reasoning exercise:** The host bind-mounts `/srv/app` into a container at `/data`. The container writes `/data/report.txt`, then mounts a tmpfs at `/data/cache`. With propagation set to `private`, does the host see the new report file, and does it see the new tmpfs mount?

**Answer:** If the bind mount is writable and no other filesystem hides the path, the host sees `report.txt` because both paths access the same underlying data. The host does not receive the new tmpfs mount event because `private` propagation does not send events to another namespace. Sharing file data and propagating mount changes are separate mechanisms.

## Further reading

- [Mount options, namespaces, and filesystem boundaries](../mount-options-and-filesystem-namespace/) explores mount options, `nodev`, `nosuid`, `noexec`, and propagation.
- [Container lifecycle and isolation layers](../container-lifecycle-and-security/) places mount namespaces alongside user, PID, and network namespaces and cgroups.
- [Paths, the VFS, and open files](../vfs-path-resolution-and-open-file/) explains how the kernel resolves pathnames to file objects.

## References

- [mount_namespaces(7)](https://man7.org/linux/man-pages/man7/mount_namespaces.7.html), mount trees, namespaces, and propagation.
- [proc_pid_mountinfo(5)](https://man7.org/linux/man-pages/man5/proc_pid_mountinfo.5.html), per-process mount information.
- [findmnt(8)](https://man7.org/linux/man-pages/man8/findmnt.8.html) and [unshare(1)](https://man7.org/linux/man-pages/man1/unshare.1.html), inspecting mount trees and creating namespaces.
