---
title: "Observing Linux processes: state, threads, and system calls"
category: "Operating System"
tags: ["linux", "process", "monitoring", "strace"]
description: "Read process snapshots and activity over time; trace file descriptors, threads, and kernel calls."
updated: 2026-10-28
translationKey: "operating-system/linux-process-observation"
---

A process is a useful view of a running program, but it is not always the smallest unit that uses CPU. Linux schedules tasks that may include multiple threads; threads in one process share much of their address space and resources, but are scheduled separately. To understand a slow application, know whether you are observing a process, a thread, or something they are waiting for.

## Snapshots and continuous views

`ps` takes a snapshot of processes at one point in time. Use it to inspect PID, PPID, user, state, and command; optional columns help narrow an investigation. For example, `ps -eo pid,ppid,user,stat,etime,pcpu,pmem,comm --sort=-pcpu` sorts processes by CPU at the time of the snapshot. It is not history: a short-lived process may disappear before the command runs.

`top` refreshes its display continuously. By default, processes currently using more CPU tend to appear near the top; you can filter by user, sort by CPU or memory, or watch a PID. `htop` is an optional tool with a different interface. Columns and CPU calculations vary by tool; read its description rather than assuming every display uses the same denominator.

`/proc` is a pseudo-filesystem interface to kernel information, not a directory of immutable log files. `/proc/PID/status`, `/proc/PID/stat`, `/proc/PID/fd`, and `/proc/PID/task` expose different views; access may be restricted by user or a `hidepid` mount option.

## State answers “running or waiting?”

State symbols depend on `ps` or `top`, but commonly distinguish:

- **Running/runnable:** the process is executing or ready but waiting for CPU.
- **Interruptible sleep:** it is waiting for an event; a signal may wake or end the wait.
- **Uninterruptible sleep (`D` in many tools):** it is waiting for a kernel operation that cannot be interrupted immediately, often I/O. A termination signal may take effect only after the wait returns.
- **Stopped/traced:** job control, a debugger, or a tracer has stopped it.
- **Zombie (`Z`):** it has exited but its parent has not collected the exit status. A zombie does not run or use CPU; investigate why its parent has not reaped it.

State is a snapshot. A process can switch quickly between runnable and sleeping; a single `D` does not prove a device is broken. Compare multiple observations and correlate them with I/O, logs, and the parent-child relationship.

## Processes and threads

A thread is a schedulable task. Threads in one process commonly share the address space, file descriptors, and other state; each still has its own TID and CPU state/stack. Threads can run on multiple cores at once, so their combined CPU time can exceed the elapsed time from start to finish.

By default, `ps` and `top` usually group or show processes. With procps-ng, `ps -L -p PID -o pid,lwp,stat,pcpu,comm` shows thread IDs and `top -H -p PID` switches to a per-thread view. Use a thread view when a process has high CPU use and you need to find which thread is busy. Signaling an individual TID is usually not a safe way to manage a program unless you understand how it creates and synchronizes threads.

## CPU time differs from elapsed time

`time command` measures three values:

- **real:** elapsed time from start to finish, including waits for CPU, disk, network, or locks.
- **user:** CPU time spent running code in user mode.
- **sys:** CPU time spent in the kernel on behalf of the program.

If `real` is much larger than `user + sys`, the program may be waiting for a resource; this is a clue, not a diagnosis. On a multithreaded program, total user/system CPU can exceed real time because multiple cores run at once. A shell often has its own `time` command; `/usr/bin/time` provides additional statistics such as page faults and maximum resident set size.

## Open files and the path actually in use

In Unix, a file descriptor refers to an open kernel object: a regular file, directory, pipe, socket, device, or event handle. Removing a filename from a directory does not mean the process closed its descriptor. `lsof -p PID` lists objects held by a process; `lsof /path` finds processes referring to a path. The command may need extra privileges to inspect other users' processes and may produce a large amount of output.

`/proc/PID/fd` shows symbolic links for a process's descriptors. Correlate them with process state and filesystem usage to find a file that was unlinked but still consumes space because its descriptor remains open.

## Trace when logs do not explain the failure

`strace` records system calls a process asks the kernel to perform, along with results and errors. Run `strace -f -o trace.log command ...` to follow child processes and write to a file; `strace -p PID` attaches to a running process when permitted. Filtering by system call or time may reveal a missing file, denied permission, failed connection, or blocked call. Output is often large and tracing changes timing; avoid tracing for too long or collecting unnecessary sensitive data.

`ltrace` observes some dynamic-library calls at the user-space boundary; it does not replace `strace` and has limitations with static binaries, optimization, and security mechanisms. Use it only when the question concerns library calls.

## Investigate a slow process

1. Record the PID, parent, user, time, and symptoms.
2. Compare a `ps` snapshot with a `top` or `pidstat` time series; identify whether the process or one thread is using CPU.
3. Read state alongside `wchan`, open files, and logs to find waits.
4. Compare `real`, `user`, and `sys` to distinguish CPU execution from waiting.
5. Use `strace` or a targeted profiler only after forming a specific hypothesis; account for overhead and sensitive data.
6. Confirm the result with the same measurement after addressing the cause.

Do not make `kill -9` the first step. If the process still responds, a normal shutdown signal gives it a chance to flush data and close resources.

## Check your understanding

**A process has eight fully busy threads on eight cores. Can their total CPU time exceed real time?** Yes. CPU time is summed across threads and cores.

**Can an unlinked file continue to consume disk space?** Yes. If a process still holds a descriptor, the filesystem cannot reclaim its inode and blocks.

**Does `strace` directly reveal the root cause of every failure?** No. It shows system calls and results at the kernel boundary; interpret them in the program's context.

## Read next

[Linux resource monitoring and cgroups](../linux-resource-monitoring-cgroups/) connects processes to system-wide CPU, memory, and I/O. [Cgroups: CPU, Memory, and Process Limits](../linux-cgroups-cpu-memory-pids/) explains current group-level controls.

## References

- [`proc(5)`](https://man7.org/linux/man-pages/man5/proc.5.html), [`ps(1)`](https://man7.org/linux/man-pages/man1/ps.1.html), [`top(1)`](https://man7.org/linux/man-pages/man1/top.1.html)
- [`lsof(8)`](https://man7.org/linux/man-pages/man8/lsof.8.html), [`strace(1)`](https://man7.org/linux/man-pages/man1/strace.1.html), [`ltrace(1)`](https://man7.org/linux/man-pages/man1/ltrace.1.html)
- [`time(1)`](https://man7.org/linux/man-pages/man1/time.1.html)
