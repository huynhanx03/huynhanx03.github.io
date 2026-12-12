---
title: "Process Limits, File Descriptors, and ulimit"
category: "Operating System"
tags: ["linux", "process", "resource-limits"]
description: "Trace soft/hard limits, file descriptors, and process limits to find the actual cause of resource exhaustion."
updated: 2026-10-30
translationKey: "operating-system/linux-process-limits-ulimit"
---

A process cannot use unlimited resources. Linux provides process resource limits (rlimits), system-wide limits, and cgroup limits. These layers can affect the same operation, but they are not interchangeable.

## Soft limits, hard limits, and inheritance

Each rlimit has two values:

- The **soft limit** is the threshold currently enforced.
- The **hard limit** is a ceiling an unprivileged process usually cannot raise beyond.

A process can lower its soft limit; it can usually raise the soft limit up to the hard limit. Raising the hard limit requires appropriate privilege. A child created with fork inherits the parent's limits, and those limits are preserved across execve. On Linux, rlimits are process attributes shared by the threads in that process.

The ulimit command is commonly a shell builtin. It changes the current shell's limits and affects child processes started afterward; it does not change a service already running under systemd.

## File descriptors: EMFILE and ENFILE differ

A file descriptor (FD) is an integer a process uses to refer to an open file, socket, pipe, terminal, and other objects. RLIMIT_NOFILE limits the descriptors a process may open; Linux defines the limit value as one greater than the highest descriptor number allowed.

- EMFILE usually means a process reached its own FD limit.
- ENFILE usually reports that the system-wide open-file table is exhausted.

An application can run out of FDs because of a leak, more concurrent connections, logs or sockets that are not closed, or a library opening additional files. Inspect /proc/PID/fd, /proc/PID/limits, and lsof -p PID. A single count may not reveal a leak; observe descriptor counts and errors over time.

A systemd unit can set LimitNOFILE=. Limits from a terminal, unit file, manager, and kernel may differ. Before raising a limit, identify which layer sets it and whether the workload legitimately needs that many descriptors.

## Process or thread creation can fail

On Linux, RLIMIT_NPROC limits the number of processes—or more precisely, threads—belonging to the caller's real UID. It does not count only one process's children. Once the limit is reached, fork can fail with EAGAIN; UID 0 and processes with certain capabilities are exempt from RLIMIT_NPROC enforcement.

The cgroup PID controller is independent: pids.max limits the number of tasks in a cgroup and can make fork or thread creation fail even when the rlimit is high. Insufficient RAM or stack, host-wide limits, and runtime policy can cause similar failures. Therefore, not every “resource temporarily unavailable” error is caused by ulimit.

## Diagnose by scope

1. Get the PID of the process that is failing, not just the shell that started it.
2. Read /proc/PID/limits for that process's actual soft and hard limits.
3. For EMFILE, inspect /proc/PID/fd and error logs; look for a leak or a rising connection count.
4. For task-creation errors, inspect pids.current/pids.max in the cgroup and the total thread count for the real UID.
5. If systemd manages the service, inspect its unit and LimitNOFILE= or LimitNPROC=, then check the effective configuration.
6. Raise a limit only after identifying a legitimate need; otherwise, it merely delays exhaustion.

prlimit --pid PID can inspect another process's limits when permissions allow. A runtime limit change is not necessarily persistent configuration; the systemd unit, session manager, PAM, or shell configuration may set a different value at the next launch.

## Example

A service with many connections reports EMFILE. If the administrator's terminal shows ulimit -n as 65536, that does not prove the service has the same limit. Read the service's /proc/PID/limits; if its soft limit is lower, inspect LimitNOFILE in the unit and the manager configuration. If the limit is already high but the number of FDs keeps growing, look for a leak before raising it again.

If fork fails while FD counts stay stable, inspect EAGAIN, pids.max, and total threads for the UID. Both errors can look like “new work cannot be created,” but they come from different counters.

## Check your understanding

**Does running ulimit -n in a terminal change an already-running service?** No. It changes the shell and later child processes.

**Does a socket use a file descriptor?** Yes.

**Does RLIMIT_NPROC on Linux count only a process's children?** No. It counts processes/threads for the real UID, subject to UID and capability exemptions.

**Does raising the hard limit fix an FD leak?** No. It only delays exhaustion and may increase pressure on the system.

+**Reasoning exercise:** Your terminal reports ulimit -n as 65536, but an already-running service gets EMFILE when opening another socket. Does the terminal value prove that the service has the same limit, and what should you inspect next?

**Answer:** No. ulimit changes the current shell and later child processes; it does not modify an already-running service. Read that service’s /proc/PID/limits and current FD count. If its soft limit is low, inspect the effective setting such as LimitNOFILE=. If the FD count keeps growing before reaching the limit, investigate a leak before raising the limit.

## Further reading

- [Cgroups for CPU, Memory, and PIDs](../linux-cgroups-cpu-memory-pids/) limits resources by process group.
- [Resource Monitoring and Pressure](../linux-resource-monitoring-cgroups/) connects symptoms to system counters.
- [Processes and Job Control in the Shell](../linux-jobs-and-process-control/) distinguishes child processes, jobs, and exit status.

## References

- [getrlimit(2)](https://man7.org/linux/man-pages/man2/getrlimit.2.html), soft/hard limits, RLIMIT_NOFILE, RLIMIT_NPROC, and inheritance across fork/exec.
- [prlimit(1)](https://man7.org/linux/man-pages/man1/prlimit.1.html), inspecting and changing process rlimits when permitted.
- [systemd.exec(5)](https://www.man7.org/linux/man-pages/man5/systemd.exec.5.html), LimitNOFILE= and service limits.
- [cgroups(7)](https://man7.org/linux/man-pages/man7/cgroups.7.html), cgroup PID limits.
