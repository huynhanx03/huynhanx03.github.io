---
title: "The Linux Filesystem Hierarchy: /etc, /var, /usr, /proc, and /sys"
category: "Operating System"
tags: ["linux", "filesystem", "fhs", "procfs"]
description: "Read Linux directory locations by purpose and distinguish configuration files from the kernel's virtual filesystems."
updated: 2026-10-28
translationKey: "operating-system/linux-filesystem-hierarchy"
---

Linux presents mounted filesystems as one tree beginning at `/`. Standard directory names suggest where data belongs, helping operators distinguish host configuration, shared programs, changing data, and runtime state. These are conventions that help programs and administrators cooperate, not a promise that every distribution has a byte-for-byte identical layout.

## Common directories

| Path | Common role | How to reason about it |
| --- | --- | --- |
| `/etc` | Host-specific and service configuration | Look for administrator-managed configuration; do not assume every application has a file here. |
| `/usr` | Most programs, libraries, documentation, and shared data | It is not a user's home directory. A package manager commonly owns its contents, and it may be mounted read-only. |
| `/var` | Changing data: logs, spool files, caches, and service state | Look here for data that changes over time; identify its owner before deleting it. |
| `/home`, `/root` | Home directories for ordinary users and root | A home may live on another filesystem or network storage. `/root` is separate so administration can work when `/home` is unavailable. |
| `/tmp`, `/var/tmp` | Temporary files | `/tmp` may be cleaned at reboot or by policy; `/var/tmp` is commonly for files that should last longer, but check the machine's policy. |
| `/run` | PIDs, sockets, and runtime state since the current boot | Commonly tmpfs; its contents are rebuilt after reboot. `/var/run` is often a compatibility name for `/run`. |
| `/dev` | Device nodes and device interfaces | It is not a complete inventory of all hardware. |
| `/proc` | Process information and some kernel interfaces/parameters | procfs generates content from kernel state; writing to selected paths can change parameters. |
| `/sys` | Device model, drivers, buses, and selected kernel attributes | sysfs reflects kernel objects; it is not an ordinary data-file tree. |
| `/boot`, `/efi` | Kernel, bootloader, and/or EFI System Partition | Their presence and separate mounts depend on the machine, firmware, and installation. |
| `/media`, `/mnt` | Mount points for removable media or temporary administrator mounts | These are attachment points, not device formats. |
| `/opt`, `/usr/local`, `/srv` | Add-on software, administrator-installed software, or service payload | Their exact use depends on convention and system design. |

Under `/usr`, common locations include `bin` and `sbin` for commands, `lib`/`libexec` for libraries and helpers, `share` for architecture-independent data, `include` for development headers, `man`/`info` for documentation, and `local` for administrator-installed software. These are conventional locations, not necessarily separate filesystems.

The Filesystem Hierarchy Standard describes common placement; systemd's `file-hierarchy(7)` adds a modern view for systems using systemd. Some distributions merge `/bin`, `/sbin`, and `/lib` into locations under `/usr` using symlinks. Distinguish stable path names from a specific physical layout.

## procfs and sysfs are not persistent data

`/proc/<pid>` provides a view of a process; other files such as `/proc/meminfo` expose system information. `/sys/devices` represents device relationships, while symlinks such as `/sys/block` provide a view by device type. These filesystems are kernel-provided read/write interfaces, not ordinary saved files on disk.

Some files have side effects when written. Use `sysctl` for supported kernel parameters under `/proc/sys`; attributes in `/sys` need an interface documented by their subsystem. Read the documentation before changing them because an incorrect value may immediately alter device or kernel behavior.

## Package ownership

Program files under `/usr` are commonly owned by a package manager. Editing a binary or vendor file directly may be overwritten during an update, fail package verification, or make the machine hard to reproduce. Use an application-supported override mechanism—such as a file under `/etc` or a drop-in—instead of modifying the installed file.

## A path is not the underlying filesystem

A path is a name resolved through directory entries starting at `/`; it does not reveal the disk, partition, or filesystem underneath. `findmnt -T /var/log`, `df -T /var/log`, and `stat /var/log` answer different questions: which mount contains the path, filesystem capacity, and object metadata. A symlink can make the logical name differ from the physical path; bind mounts can expose one filesystem at multiple locations.

## Summary

- Path names suggest a role; distributions may merge or change the physical layout.
- `/etc` commonly holds configuration, `/usr` shared software, `/var` changing data, and `/run` state for one boot.
- `/proc` and `/sys` are kernel interfaces; selected writes change real system state.
- `/tmp` may be cleaned; do not put persistent data there without understanding policy.
- `/usr` is commonly package-managed; use supported override paths.

## Check your understanding

**Can you infer that `/var/log` is on a separate physical disk from its path name?** No. Only the mount table and filesystem topology show where it lives.

**Are files in `/tmp` guaranteed to survive a reboot?** No.

**Is editing a binary in `/usr/bin` a way to configure an application?** Usually not; use the appropriate configuration, service override, or package mechanism.

**Is `/sys/devices` an independent saved copy of device data?** No. It is a sysfs view of the kernel's device model.

## Further reading

Combine the hierarchy with [mounts and namespaces](../linux-storage-mounts/), [storage](../linux-block-storage-stack/), and [service troubleshooting](../linux-service-troubleshooting/) to find the right configuration, log, or device.

## Sources

- Brian Ward, *How Linux Works*, 3rd ed., Chapter 2, pp. 42–44: the root hierarchy, `/usr`, kernel location, and system directories.
- [Filesystem Hierarchy Standard](https://specifications.freedesktop.org/fhs/latest/) and systemd [`file-hierarchy(7)`](https://www.freedesktop.org/software/systemd/man/latest/file-hierarchy.html).
