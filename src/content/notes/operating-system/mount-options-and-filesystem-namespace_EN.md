---
title: "Mounts, Mount Namespaces, and Filesystem Boundaries"
category: "Operating System"
tags: ["operating-system", "filesystem", "mount", "namespace"]
description: "Distinguish mounts from data copies, understand propagation, and use mount options within their actual scope."
updated: 2026-10-30
translationKey: "operating-system/mount-options-and-filesystem-namespace"
---

Linux does not require each filesystem to appear as a separate drive letter. The kernel attaches a filesystem or directory tree to a path in the mount tree. From a program's point of view, many filesystems therefore appear below one tree of names rooted at /.

This raises an important question when using containers or bind mounts: **which mount tree can a process see, and do those paths refer to the same data?**

## A mount namespace is a view, not a copy of the data

A mount namespace defines the set of mounts visible to a process. When a new namespace is created, the kernel initializes it from an existing mount tree; later mounts or unmounts can be confined to that namespace, depending on propagation. Multiple processes can share one namespace.

A new namespace does not copy files, partitions, or filesystems. Two namespaces can have different mount trees while still referring to the same file and data. If one process can write that file, another namespace that can access the same object may see the change.

A mount namespace therefore separates **the view of paths**. By itself, it does not create an independent data copy, grant safe file permissions, or replace a user namespace, Unix permissions, capabilities, or an LSM.

## A bind mount adds another path to the same object

A bind mount attaches an existing file or directory at another location. It does not copy data. If both paths permit writes, a change through either path is visible through the other.

A regular bind mount attaches the specified mount. A recursive bind, commonly written as rbind, also brings child mounts below the source directory into the destination tree. This is useful when a container needs a complete data tree, but it can accidentally expose sensitive host mounts inside the container.

A read-only bind mount can block writes through the **destination path** while leaving the source mount writable. This is an attribute of the mount view; it does not make every path to the filesystem read-only. For isolation, inspect all accessible paths and child mounts.

## Propagation controls whether mount events spread

Two mounts can originate from the same mount tree but follow different rules for propagating mount and unmount events. Common types are:

| Type | Mount/unmount events |
| --- | --- |
| **shared** | Propagate to peer mounts in both directions. |
| **slave** | Receives events from its master; events under the slave do not propagate back to the master. |
| **private** | Events do not propagate into or out of the mount. |
| **unbindable** | Like private, and also cannot be used as the source of a bind mount. |

This describes event direction; these are not four kinds of filesystems. A slave mount can also belong to its own peer group, receiving events from a master while sharing events with its own peers.

Do not infer propagation from the fact that a “container was created.” Defaults depend on how the namespace was created and on system configuration. Some tools create a mount namespace and then make the tree private to isolate events; an application calling the system calls directly can choose a different policy. Inspect the actual state.

## Protective options apply to a mount

These options narrow how a process can use the current mount. They do not replace access control and security policy at other layers.

| Option | Main effect | Limitation |
| --- | --- | --- |
| **ro** | Blocks writes through this mount. | A read-only bind mount does not make other mounts of the same filesystem read-only; an administrator with sufficient privilege can change the mount configuration. |
| **nodev** | Does not interpret special device files on the mount as device nodes that can be opened to access devices. | It does not replace file permissions, device cgroups, or other policy. |
| **nosuid** | Ignores set-user-ID/set-group-ID on the mount; Linux also restricts file capabilities under this mount flag. | It does not remove every way a program could gain elevated privileges. |
| **noexec** | Prevents direct execution of a file as an executable from the mount. | It does not prevent every way an interpreter can read the file; this is not a malware sandbox. |

Some attributes, such as nosuid, nodev, and noexec, are associated with a mount point in the VFS layer and are not necessarily flags for the entire filesystem. Read-only has additional interaction between the mount attribute and the filesystem, so inspect both VFS options and filesystem options when diagnosing behavior.

## fstab describes persistent mounts

/etc/fstab records the source, mount point, filesystem type, and options used when the system configures mounts. UUIDs or labels are usually more stable than names such as /dev/sdb1, because device discovery order can change.

Options such as _netdev help the system recognize a network-dependent mount; nofail can allow boot to continue when a device is absent. Use them only when the system can really operate without that mount. If an application writes to the mount directory while the drive is not mounted, it may accidentally write into the directory on the root filesystem.

Before changing the configuration, inspect the current state, confirm the device, and test in an appropriate environment. An invalid fstab entry can fail to mount or make boot wait for a device.

## Inspect active mounts

To see the source, filesystem, and effective options, use:

    findmnt -o TARGET,SOURCE,FSTYPE,VFS-OPTIONS,FS-OPTIONS,PROPAGATION

In /proc/self/mountinfo, the shared, master, and propagate_from tags help identify propagation relationships. This is useful when a host mount unexpectedly appears in a container or a removable device is missing where expected.

A short diagnostic example:

1. A container sees /app/data, but the application cannot write.
2. Use findmnt to confirm the path's source and inspect VFS options; ro may explain the write failure.
3. If the container sees a new mount created on the host, inspect propagation on the parent mount.
4. If changes made on the host also appear inside the container, both paths refer to the same data through a bind mount; this is not a broken synchronization copy.

## Check your understanding

**Does creating a mount namespace copy all files?** No. It creates a separate mount view initialized from an existing tree; the underlying data can still be shared.

**Does a bind mount create an independent copy of the data?** No. It adds another path to the same object.

**Does mounting /data with ro make every other path to the same filesystem read-only?** Not necessarily. ro may apply only to that mount view.

**Does noexec mean a process cannot read or interpret a script there?** No. It blocks direct execution from the mount, not every way to consume file contents.

## Further reading

- [VFS, Pathnames, and Open Files](../vfs-path-resolution-and-open-file/) follows a name to an object and file descriptor.
- [The Linux Filesystem Hierarchy](../linux-filesystem-hierarchy/) explains common system directories and mount points.
- [Container Lifecycle and Isolation Layers](../container-lifecycle-and-security/) places mount namespaces beside user, PID, and network namespaces.

## References

- [mount_namespaces(7)](https://man7.org/linux/man-pages/man7/mount_namespaces.7.html), namespace scope, bind mounts, and propagation.
- [mount(8)](https://man7.org/linux/man-pages/man8/mount.8.html), VFS options, filesystem options, and read-only bind mounts.
- [mount(2)](https://man7.org/linux/man-pages/man2/mount.2.html) and [mount_setattr(2)](https://man7.org/linux/man-pages/man2/mount_setattr.2.html), kernel mount behavior.
- [findmnt(8)](https://man7.org/linux/man-pages/man8/findmnt.8.html), inspecting active mounts.
- [fstab(5)](https://man7.org/linux/man-pages/man5/fstab.5.html), boot-time mount configuration.
