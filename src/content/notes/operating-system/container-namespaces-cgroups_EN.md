---
title: "Containers: namespaces, cgroups, and filesystem images"
category: "Operating System"
tags: ["containers", "namespaces", "cgroups", "linux"]
description: "Understand a container as a group of processes isolated by kernel features, not a miniature virtual machine."
updated: 2026-10-28
translationKey: "operating-system/container-namespaces-cgroups"
---

A container is not a single kernel mode. It is a group of processes running with a root filesystem, resource view, and limits assembled from several Linux mechanisms. An ordinary Linux container shares the host kernel; its user space can come from a different distribution. A runtime such as Docker, Podman, or containerd prepares the environment and launches processes inside it.

## Namespaces create a separate view

Linux namespaces create separate views of selected global resources. A PID namespace gives processes a different PID tree; a mount namespace has its own mount tree; a network namespace has its own interfaces, routes, sockets, and firewall state; an IPC namespace separates some interprocess communication mechanisms; a UTS namespace gives a private hostname/domain name; a user namespace maps UIDs/GIDs; and a cgroup namespace changes the view of cgroup paths. Namespaces can be nested, so processes in a parent PID namespace may still see processes in a child namespace according to PID-namespace rules.

A namespace does not make the kernel an absolute security boundary. Processes still call the same kernel; sensitive mounts, devices, capabilities, and access permissions need separate control. A user namespace can map UID 0 inside a container to an unprivileged host UID, so “root in the container” is not necessarily host root; the result depends on mappings, runtime, and configuration.

## Cgroups limit and measure resources

Cgroups group processes in a hierarchy to monitor or control CPU, memory, I/O, and process count. Available controllers depend on the kernel and hierarchy configuration. A CPU limit can cause throttling even when the host has spare CPU; a memory limit can trigger OOM inside a cgroup while the host still has free RAM; `pids.max` limits the number of processes/threads in a cgroup. Cgroups also expose counters and pressure signals for diagnosis, not only hard limits.

An `rlimit` applies to an individual process and, depending on the limit, its process children; a cgroup groups a workload for measurement and control at group scope. Their scopes differ.

Namespaces answer “what can a process see?”; cgroups answer “how much can the process group use?” They complement one another but do not configure a complete filesystem, privilege, or network environment by themselves.

## Images, layers, and writable layers

Processes need a root filesystem to find executables, libraries, configuration, and data. `chroot` changes the root directory visible to a process; by itself, it does not isolate PIDs, networking, mounts, devices, or system calls, so it is not a complete sandbox. Modern runtimes combine a mount namespace, a separate root filesystem, user mappings, permissions, and other policies.

An image is commonly stored as read-only filesystem layers. A runtime combines lower layers with a writable layer for each container; OverlayFS can share lower layers, record changes in an upper layer, and copy a file up when it is first modified. This shares base data, but new or changed files in the writable layer follow the container's lifecycle. A volume or bind mount has a lifecycle outside the container and is a better fit for data that must persist.

An image is not a security sandbox by itself. The runtime must also choose capabilities, syscall policy (for example seccomp), an LSM policy such as SELinux/AppArmor, user-namespace permissions, allowed devices, and mounts. Reduce privileges; use a non-root user and read-only filesystem when the application permits; restrict host paths, management sockets, and secrets. Exact behavior depends on the runtime, kernel, and distribution.

### Each layer protects a different boundary

| Mechanism | What does it control? | What does it not guarantee by itself? |
|---|---|---|
| Namespace | Views of PIDs, mounts, networking, IPC, users, and selected other resources | It does not create a separate kernel, limit CPU/RAM by itself, or block every path to the host |
| Cgroup | Groups a workload, measures it, and limits CPU, memory, I/O, or process count through enabled controllers | It is not an access-control policy for files or system calls |
| Linux capabilities | Splits some privileged operations into grants that can be added or dropped separately | It is not a system-call filter; each operation still has capability and namespace checks |
| Seccomp | Allows, rejects, or handles system calls based on their number and arguments | It does not replace filesystem/LSM policy; a filter does not understand a syscall's high-level meaning |
| LSM such as SELinux/AppArmor | Applies access-control policy to kernel objects | It only has the effect of the policy actually loaded and attached to the workload |
| Mount and device policy | Decides which filesystem tree, host paths, and devices enter the container | A broad bind mount or management socket can reopen access hidden by another namespace |

Read the configuration as overlapping layers. For example, a namespace may give a process a separate root filesystem, but bind-mounting the host's `/` into it gives the process a path to host files. A user namespace may change what UID 0 means, but a powerful capability, broadly exposed device, or sensitive system call still needs to be checked against the actual configuration. Cgroups mainly control resource amounts; seccomp reduces the available syscall set; an LSM decides some access to objects. None replaces the others. For untrusted workloads, evaluate the shared kernel too and consider a VM when a separate kernel boundary is needed.

## VMs and containers

| Property | VM | Common Linux container |
| --- | --- | --- |
| Kernel | Separate guest kernel | Shares host kernel |
| Startup | Boots a guest OS | Starts an isolated process |
| Isolation | Hypervisor and virtual devices | Namespaces, cgroups, and kernel policy |
| Compatibility | May run another OS within hypervisor limits | Depends on a compatible host kernel |

This is a general model; technologies such as microVMs or unikernels create variations. Choose based on threat model, compatibility, startup time, density, and operations.

## Summary

- A container is a process configured for isolation and limits, commonly sharing the host kernel.
- Namespaces isolate views; cgroups group and limit resources.
- Image and writable layers have a different lifecycle from data volumes.
- A container is not an absolute sandbox; the kernel remains shared attack surface.
- VMs and containers trade off kernel isolation, cost, and compatibility.

## Check your understanding

**Does a container have its own kernel like a VM?** A common Linux container uses the host kernel.

**Do namespaces limit CPU?** No. Cgroups manage CPU resources.

**Will data in the writable layer certainly survive container deletion?** No. Use an appropriate persistent volume or storage.

## Read next

Production containers require understanding image provenance, network policy, and resource limits; these topics connect to Network.

## Further reading

- [Linux namespaces(7)](https://man7.org/linux/man-pages/man7/namespaces.7.html)
- [Linux kernel Control Group v2 documentation](https://docs.kernel.org/admin-guide/cgroup-v2.html)
- [Linux kernel OverlayFS documentation](https://docs.kernel.org/filesystems/overlayfs.html)
- [Seccomp BPF, Linux kernel documentation](https://docs.kernel.org/userspace-api/seccomp_filter.html)
- [Linux Security Modules, Linux kernel documentation](https://docs.kernel.org/security/lsm.html)
- [Linux capabilities, man page](https://man7.org/linux/man-pages/man7/capabilities.7.html)
- [Linux kernel self-protection](https://docs.kernel.org/security/self-protection.html)
- [LXC introduction](https://linuxcontainers.org/lxc/)
