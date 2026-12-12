---
title: "/proc, /sys, and Kernel Interfaces"
category: "Operating System"
tags: ["linux", "procfs", "sysfs", "kernel"]
description: "Read procfs, sysfs, and sysctl as interfaces with distinct contracts instead of treating them as ordinary files."
updated: 2026-10-30
translationKey: "operating-system/proc-sys-kernel-interfaces"
---

Linux exposes information and some kernel controls through virtual filesystems. Their names look like files and directories, but their contents often reflect kernel state at read time; writing to some paths changes configuration immediately. Before using an interface, identify what it describes, which namespace it belongs to, and whether a change survives reboot.

## /proc exposes process and system state

/proc is a pseudo-filesystem provided by the kernel and commonly mounted at /proc. Each /proc/PID directory describes a process visible in the current PID namespace. For example:

- status summarizes state, UID, threads, and memory.
- cmdline contains the arguments passed when the program was started; strings are separated by NUL bytes, not necessarily spaces.
- fd/ has one link for each open file descriptor.
- maps lists mapped virtual-address regions.
- stat contains compact fields intended more for tools than for people to read.

Paths such as /proc/meminfo, /proc/stat, and /proc/interrupts describe broader system state. Some entries are read-only; others can be written to control behavior. Do not assume that everything under /proc is static data or one uniform API.

The PID namespace affects which processes appear and which PIDs are shown. If a program must see the right set of container processes, both the PID namespace and the way /proc is mounted matter. Mount policies such as hidepid can further restrict visible information.

## /sys represents the kernel's device model

sysfs is commonly mounted at /sys. It exposes the kernel model of devices, drivers, buses, modules, and their relationships:

- /sys/devices reflects the device tree.
- /sys/class groups devices by function, often using links to /sys/devices.
- /sys/bus describes buses and related drivers.
- /sys/module exposes loaded kernel modules and some of their attributes.

Udev is a userspace component that reacts to device events and applies naming and permission rules for /dev. Sysfs exposes the model inside the kernel; udev uses those events to create conventions commonly used by applications and administrators. They cooperate, but they are not the same filesystem or service.

Some sysfs attributes are writable, but a write may change device or driver state. Use only attributes with documented behavior and ABI; a writable file is not necessarily an interface that remains stable across kernels.

## /proc/sys and sysctl tune kernel parameters

/proc/sys/ contains some parameters that can be read or changed at runtime. The sysctl command offers a readable way to access many of them by name:

    sysctl net.ipv4.ip_forward

Writing a value with sysctl usually changes runtime state immediately. It does not automatically save the configuration across reboot. On many distributions, persistent configuration belongs in /etc/sysctl.conf or files under /etc/sysctl.d/*.conf, which the boot system later loads.

Not every sysctl has the same scope. Some belong to a network namespace; others affect the whole system. Some kernel interfaces cannot be changed freely from a container. Find the documentation for the exact parameter and check its namespace and scope before changing it.

Keep three actions distinct:

1. Read the current value.
2. Change runtime state for an experiment.
3. Save configuration to be reapplied at boot.

When investigating, record the old value and where you changed it so you can restore it. Avoid running sysctl --system just to inspect configuration; it loads configured values into the kernel.

## Check an interface before relying on it

First check whether /proc and /sys are mounted with the expected filesystem types:

    findmnt --target /proc
    findmnt --target /sys

Then read the man page and kernel ABI documentation for the exact path. For sysfs, prefer attributes documented under Documentation/ABI; for sysctl, consult the kernel admin-guide documentation for the relevant subsystem. To identify a process's namespace view:

    readlink /proc/PID/ns/pid
    readlink /proc/PID/ns/net

The namespace links have different inode numbers when processes belong to different namespaces. The same pathname does not guarantee the same scope or value.

A safe workflow is to read the value, confirm its scope, find its documentation, try a reversible change, and only then decide whether it belongs in persistent configuration.

## Check your understanding

**Is /proc/PID/cmdline always a space-separated string as shown in a terminal?** No. Arguments are separated by NUL bytes and may need a tool to render them readably.

**Are sysfs and udev the same component?** No. Sysfs represents the kernel model; udev handles device events in userspace.

**Does a runtime sysctl change automatically survive reboot?** No, unless saved in persistent configuration.

**May you write to a sysfs attribute just because its file permissions allow it?** No. Know the attribute's contract, scope, and effect.

+**Reasoning exercise:** You change a value with sysctl in a terminal, reboot, and see the old value return. Why? Which interface would you inspect for process/kernel state, the kernel device model, and device nodes?

**Answer:** sysctl usually changes runtime state; persistence requires configuration that the system reapplies at boot, such as a sysctl.d file. /proc exposes process and kernel state, /sys exposes the kernel/device model, and /dev contains device nodes that programs open. These are distinct interfaces, not interchangeable directories.

## Further reading

- [Linux Devices and udev](../linux-devices-udev/) connects hardware events to names and permissions in /dev.
- [Linux Process and Signal Interfaces](../linux-proc-signals-jobs/) uses procfs to observe processes.
- [Namespaces and cgroups](../container-namespaces-cgroups/) distinguishes resource views from resource limits.

## References

- [proc(5)](https://man7.org/linux/man-pages/man5/proc.5.html) and [proc_sys(5)](https://www.man7.org/linux/man-pages/man5/proc_sys.5.html), procfs and /proc/sys parameters.
- [sysfs(5)](https://man7.org/linux/man-pages/man5/sysfs.5.html), sysfs structure and writable attributes.
- [Linux kernel: The /proc Filesystem](https://docs.kernel.org/filesystems/proc.html), the procfs interface.
- [Linux kernel: ABI documentation](https://docs.kernel.org/admin-guide/abi.html), scope and stability of kernel interfaces.
- [sysctl.d(5)](https://man7.org/linux/man-pages/man5/sysctl.d.5.html), persistent sysctl configuration on many systemd systems.
