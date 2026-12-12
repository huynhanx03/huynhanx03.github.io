---
title: "The Linux Kernel, Userspace, and User Identities"
category: "Operating System"
tags: ["linux", "kernel", "user-space", "permissions"]
description: "Connect Linux layers from hardware to processes, distinguish kernel mode from the root user, and understand UID/GID."
updated: 2026-10-28
translationKey: "operating-system/linux-kernel-user-space-and-users"
---

Many components run together on a Linux system: a browser calls libraries, a service asks a database, and the kernel serves both. We do not need to understand every detail at once. Begin with a three-layer map—hardware, kernel, and userspace—and open up only the layer that answers the question at hand.

This is a reasoning model, not three completely separate boxes. A request often travels from a program through a system call, the kernel, and a driver to a device, then returns. A userspace service may also call another userspace service without passing through a fixed hierarchy.

## Why use a layered map?

Suppose an application cannot read a file. We can trace the questions: did the application resolve the right path; did the kernel reject the operation because of identity or permissions; is the filesystem mounted; did the storage device respond? Each question belongs to a different boundary. A layered model helps narrow the search before inspecting internals.

Hardware includes CPUs, RAM, controllers, and devices such as storage or network interfaces. The kernel is privileged software resident in memory; it schedules CPUs, manages memory and devices, and handles requests from processes. Userspace is where shells, services, and applications run. A process may call a library, ask another daemon for work, or request the kernel directly.

## Kernel mode and user mode

The CPU has privilege modes. Kernel mode allows the kernel to perform privileged operations; user mode restricts which instructions and memory a process can access directly. When an application needs to open a file, read a socket, or create a process, it crosses through a system call. The kernel checks the request and returns a result or an error.

This boundary limits the damage from an application error: a faulty process usually exits without directly overwriting kernel memory or another process. It is not an absolute guarantee. A broadly privileged process can still change data it is allowed to write, and a kernel or driver bug can still affect the whole system.

The kernel also runs kernel threads for some background work. The scheduler may manage them as tasks, but they execute kernel code and are not ordinary userspace processes. Do not infer privilege mode just because a task has a PID or appears in a process list.

## Four areas the kernel must coordinate

**Processes and CPUs.** Many processes appear to run at once. On one core, the kernel lets one task run and may later switch to another; on multiple cores, several tasks can truly run in parallel. When a timer interrupt occurs or a task must wait for I/O, the CPU enters the kernel. The kernel saves the required state, handles events, chooses a runnable task, restores its state, and returns to user mode. This is a context switch. A “time slice” is a useful model for one turn on the CPU, but do not assume every kernel always gives every task the same fixed slice.

**Memory.** Each process sees its own virtual address space. The MMU uses page tables set up by the kernel to translate virtual addresses to physical RAM pages and check access permissions. Thus the same virtual address in two processes can refer to different physical pages; some pages can also be shared deliberately. The kernel changes the relevant address-space state when switching between processes. Swap or backing storage can let the system keep more memory mappings than are resident in RAM, but it is slower than RAM and does not make disk space free memory.

**Devices.** Disk, network, and other device interfaces differ. Drivers hide some of those differences and connect kernel requests to hardware. Not every device is accessed through a file in `/dev`; networking, for example, mainly uses socket APIs and network interfaces.

**System calls and support.** Operations such as `open`, `read`, `write`, `fork`, or `execve` create a controlled boundary between a program and the kernel. Pseudo-devices such as `/dev/null` also have special interfaces: writes are discarded, while reads return EOF. A file-like interface does not mean the object stores bytes like an ordinary file.

## How does a command become a process?

When you type `ls` in Bash, the shell parses the command line and searches for the command according to its rules. A common conceptual path is that the shell creates a child process, arranges any required streams or redirections, and then calls a function from the `exec` family to replace the child’s program with `ls`. The kernel loads the program image; `ls` uses system calls to read a directory and write results to stdout; finally, the shell collects the exit status and displays the prompt again.

`fork()` creates a child process with an initially similar state; implementations commonly delay copying memory pages until a write requires it. `execve()` does not create a new PID: on success, it replaces the program and does not return to the old call. This model explains shell command execution well, but libraries and runtimes may use `posix_spawn`, `clone`, or another path. Do not treat the `fork`/`exec` pair as a claim that every modern application always makes those exact two system calls.

## Userspace is a collection of cooperating components

Services may provide DNS caching, logging, network configuration, printing, or database functions; other applications call them when needed. We can draw tiers to make a discussion easier, but Linux does not impose one hierarchy on every process. A better investigation asks which component called which one, through what API, and at which boundary the request stopped.

## UID, GID, and root

The kernel primarily checks numeric UIDs/GIDs attached to processes and objects; a name such as `nhan` is resolved by userspace from account data. Groups let multiple accounts share access. A process’s identity is established when it is created or changes identity; editing account files does not automatically turn every running process into a different user.

Root commonly has UID 0 and broad privileges under many traditional checks, but the process still runs in user mode. Linux also has capabilities, user namespaces, and policies such as SELinux/AppArmor; therefore, UID 0 does not always mean unrestricted access to every resource. Running a service under its own identity limits the impact if it fails or is compromised.

## Check your understanding

**Can one CPU core run two processes simultaneously?** No; the kernel alternates between them. Multiple cores can run multiple tasks at the same time.

**If processes A and B read the same virtual address, must they read the same RAM location?** No. Their page tables may map that address to different physical pages; sharing must be set up deliberately.

**Does `execve()` create a process and change its PID?** No. It replaces the program image in the current process; process creation commonly happened earlier.

**Does a root process run in kernel mode?** No. UID 0 is a userspace identity; privilege mode is a CPU execution state.

## Further reading

Explore the [process model](../process-model/), [virtual address spaces](../memory-address-space/), [system calls](../system-calls-and-traps/), and [user permissions](../linux-user-groups-sudo-authentication/). From the same map, continue into device and filesystem management.

## Sources

- Brian Ward, *How Linux Works*, 3rd ed., Chapter 1, pp. 1–10: abstraction, hardware/kernel/userspace, processes, memory, drivers, system calls, users, and groups.
- [`fork(2)`](https://man7.org/linux/man-pages/man2/fork.2.html), [`execve(2)`](https://man7.org/linux/man-pages/man2/execve.2.html), [`credentials(7)`](https://man7.org/linux/man-pages/man7/credentials.7.html).
