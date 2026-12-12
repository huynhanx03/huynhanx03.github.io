---
title: "Linux resource monitoring: CPU, memory, and I/O"
category: "Operating System"
tags: ["linux", "monitoring", "cpu", "memory", "io"]
description: "Measure resource use and contention; interpret vmstat, iostat, pidstat, and PSI in context."
updated: 2026-10-30
translationKey: "operating-system/linux-resource-monitoring-cgroups"
---

When a machine is slow, the first question is not “what should we increase?” but “which resource is the workload using, and where is it waiting?” CPU, memory, and I/O can affect one another. A large number is a clue; measure over time and connect it to a specific process, service, or cgroup.

## A snapshot is different from a time series

`ps`, `top`, and `free` show a current view. `vmstat`, `iostat`, and `pidstat` take repeated samples to expose trends during an incident. With `vmstat` and `iostat`, the first report is commonly an average since boot; omit it or label it clearly when comparing later samples, which cover only the most recent interval. `sar` can show past activity if the system was configured to collect and retain data before the incident.

A useful workflow is to record the time, collect samples every few seconds, and then identify runnable/blocked tasks and the resource showing pressure. Each utility has its own units, baseline, and normalization; do not compare two values directly just because both use a percent sign.

## CPU: busy, waiting, or throttled?

CPU time is split between user and system modes. In `vmstat`, `us` approximates time spent running user-space work and `sy` time in the kernel; `id` is idle, while `wa` is idle while disk I/O is outstanding. On a virtual machine, `st` reports virtual CPU time taken by the hypervisor for other work. Interpret these values over an interval, not from one sample.

`uptime` reports load averages over 1, 5, and 15 minutes. On Linux, load reflects runnable tasks and some uninterruptible waits; it is not CPU utilization. Comparing it with the number of logical CPUs is only a rough signal. High load with busy CPUs often suggests CPU contention; high load with less CPU activity may involve blocked tasks, memory pressure, or I/O. Inspect task states and devices to find the cause.

`nice` changes relative priority for a task in the normal class; it does not set a fixed CPU percentage. Cgroup CPU weight divides time proportionally when groups compete; a CPU quota sets a cap and can throttle tasks. Check `cpu.stat` or cgroup metrics before concluding the machine lacks CPU.

Consider a slow service whose tasks use the fair scheduling class while the host still has idle CPUs. Its cgroup has `cpu.max = 200000 100000`, a budget equivalent to two continuously busy CPUs. If `usage_usec` rises by 20,000,000 over 10 seconds, the workload used an average of two CPUs; if `nr_throttled` also rises substantially, quota is a cause to investigate. Compare the cgroup's own `cpu.pressure` to see whether tasks are waiting for CPU, then inspect `cpu.max`, `AllowedCPUs`, and the parent slice's limits. `nr_throttled` is a cumulative counter of throttling events, not a direct percentage of waiting time; `cpu.stat` also excludes throttling inherited from an ancestor. The [cgroup v2 documentation](https://docs.kernel.org/admin-guide/cgroup-v2.html) describes these counters; the [cgroup CPU note](../linux-cgroups-cpu-memory-pids/) works through a quota period.

## Memory: cache is not necessarily wasted memory

`free -h` and `/proc/meminfo` provide a system-wide view. Linux can use otherwise idle RAM for page cache; the kernel can reclaim eligible cache when applications need memory. The `available` value estimates how much memory can be allocated without heavy swapping and is often more useful than looking only at `free`. A machine with little “free” RAM may still be healthy when pressure is low.

Virtual memory maps process addresses to physical pages. The kernel brings pages in when needed (demand paging), so page faults are a normal part of program execution, not automatically an error. On Linux, a **minor fault** is handled without reading the page from storage; a **major fault** needs I/O to obtain the page, which may come from a file-backed mapping or swap. Minor faults still consume CPU and update mappings; a major fault alone does not prove thrashing. If `sysstat` is installed, `pidstat -r -p 1234 1 5` reports the process's `minflt/s` and `majflt/s` over five one-second intervals. Correlate the counters with I/O latency, memory PSI, and reclaim; do not diagnose low memory from one number. [Page fault types and copy-on-write](../page-fault-types-and-copy-on-write/) explains this accounting and the demand-zero, file-backed, and COW paths.

In `vmstat`, `si`/`so` show swap-in/swap-out rates over the interval. Seeing that swap is in use does not mean the machine is thrashing now; check for ongoing paging, `r`/`b`, I/O, and memory pressure. `vmstat -y 1 5` skips the boot-average sample and takes five samples one second apart.

### Trace a service under memory pressure while the host still has RAM

Suppose a 32 GiB machine has about 6 GiB of `MemAvailable` and low system memory PSI. Across five `vmstat -y 1 5` samples, after skipping the boot baseline, swap-in and swap-out remain zero. Yet `api.service` is slow: its cgroup has `memory.high=2 GiB`, `memory.max=3 GiB`, and `memory.current` around 2.1 GiB. Over 10 seconds, `memory.events.local` shows `high` rising from 12 to 87 while `max`, `oom`, and `oom_kill` stay at zero; the service's memory PSI reports `some avg10=24%`.

These observations can all be true at once. The host is not out of RAM, but the service has crossed `memory.high`, so the kernel throttles its tasks and sends them through direct reclaim; usage may temporarily exceed `high`. The `high` counter counts events, while PSI describes time spent stalled. No delta in `max` or `oom_kill` means this trace does not show a hard-limit event or an OOM kill. The values are constructed to explain the reasoning, not measured on a real machine.

To locate the pressure, inspect the cgroup's `memory.stat` and the parent slice's limits. If hierarchical `memory.events` reports new `high` events while `memory.events.local` stays flat, inspect descendant cgroups: the events may belong to children rather than tasks directly in the service. The [cgroup v2 note](../linux-cgroups-cpu-memory-pids/) explains the counters and the difference between `memory.high` and `memory.max`.

## I/O: identify which device is adding latency

`iostat -xz -y 1 5` samples extended statistics for block devices. Read throughput and request counts alongside `await` and queue depth; a `%util` near 100% must be interpreted for the device type and its parallelism—it does not always prove that an SSD or NVMe device has reached its limit. CPU `wa` also does not identify which device is slow.

Disk and partition statistics can overlap: I/O to a partition often appears on its parent disk too. Do not add both as independent I/O. `iotop` provides a per-task (often per-TID) view when the kernel and permissions allow it; `pidstat -d -p PID 1` reports task I/O over intervals. `ionice` sets an I/O scheduling class and priority, but its effect depends on the scheduler and device; measure first rather than assuming a priority change will speed up every disk. Caches, filesystems, and writeback mean bytes attributed to a process do not always equal physical bytes completed by the device.

## Pressure Stall Information shows workload impact

Linux PSI is exported through `/proc/pressure/cpu`, `/proc/pressure/memory`, and `/proc/pressure/io`. A `some` line is time during which at least one task is stalled on a resource; `full` is time when all non-idle tasks are stalled on that resource simultaneously. `avg10`, `avg60`, and `avg300` show percentage trends over different windows; `total` accumulates stall time.

PSI helps distinguish “the resource is busy” from “the workload is actually forced to wait.” Rising memory PSI alongside major faults/reclaim suggests checking memory limits and workload; I/O PSI with higher `await` points toward a device or storage layer; CPU PSI with a long run queue can indicate CPU contention. System-wide data may hide pressure in one cgroup, so compare per-cgroup PSI when available.

At the system level, CPU `full` has no useful definition and the kernel reports zero for compatibility. Do not interpret that as proof that no task is waiting for CPU; inspect `some`, the run queue, and per-cgroup PSI.

## Match a symptom to a measurement

| Symptom | Measure next | Question to answer |
| --- | --- | --- |
| Sustained high CPU | `top`, `pidstat -u`, thread view | Which process/thread uses CPU? Is it doing work or spinning? |
| High load, CPUs not busy | process state, `vmstat`, PSI | Are tasks waiting for I/O, pages, or another resource? |
| Available RAM falls; swap-in/out rises | `free`, `/proc/meminfo`, `vmstat`, memory PSI | Is cache reclaimable, or is work stalled? |
| Disk latency/queue rises | `iostat -xz`, `pidstat -d`, I/O PSI | Which device or process is involved? |
| One service is slow while the host is idle | cgroup limits, `cpu.stat`, `memory.events`, service logs | Is there a quota, memory high/max threshold, or ancestor limit? |

## Historical views and per-user accounting

`sar` can show past resource use if the sysstat collector was enabled and retained samples before the incident. Process accounting (`acct`) writes a record when a process terminates, with information about the process and its resource use; it does not show where a still-running process is stalling. Disk quotas limit how much filesystem space or how many inodes a user or group may consume on a filesystem with quota support. They limit filesystem usage, not a service's CPU or memory budget.

Linux also has process-level resource limits through `rlimit`. Cgroups add policies and accounting for a group of processes, so the two mechanisms apply at different scopes.

## Summary

- Measure over time; a snapshot and a since-boot average answer different questions.
- Load average counts tasks ready to run or in certain waits; it is not CPU percentage.
- Cache is often reclaimable; inspect `available`, paging, and pressure rather than only `free`.
- Page faults are normal; major faults matter when correlated with I/O waits and latency.
- Read device utilization, CPU I/O wait, and process I/O alongside queue, latency, and storage layers.
- PSI measures workload stall time, which is closer to user impact than a single usage counter.

## Check your understanding

**Does low `free` RAM prove the machine is about to run out?** No. Check `available`, reclaim, swap activity, and pressure.

**Does `vmstat` showing swap in use prove the machine is thrashing?** No. Look for active swap-in/out and stalled work.

**If the host has 6 GiB of `MemAvailable`, can a service still be under memory pressure?** Yes. Its cgroup can cross `memory.high` and incur reclaim while the host has RAM. Check cgroup PSI, `memory.events.local`, `memory.max`, OOM counters, and ancestor limits before concluding that the whole machine is out of memory.

**Does load average 6 on an eight-CPU machine mean every CPU is 75% busy?** No. Load is not utilization and also includes some uninterruptible tasks.

**Does `nr_throttled` increasing by 80 while `nr_periods` increases by 100 mean the workload waited for exactly 80% of the time?** No. These counters describe throttling events and enforcement periods, not a percentage of wall-clock time. Compare the `usage_usec` delta, cgroup PSI, quota, and parent-slice limits.

## Read next

[Cgroups: CPU, Memory, and Process Limits](../linux-cgroups-cpu-memory-pids/) explains the metrics and limits applied to a service or container.

## References

- [`vmstat(8)`](https://man7.org/linux/man-pages/man8/vmstat.8.html), [`iostat(1)`](https://man7.org/linux/man-pages/man1/iostat.1.html), [`pidstat(1)`](https://man7.org/linux/man-pages/man1/pidstat.1.html)
- [`free(1)`](https://man7.org/linux/man-pages/man1/free.1.html), [`proc(5)`](https://man7.org/linux/man-pages/man5/proc.5.html)
- [`ionice(1)`](https://man7.org/linux/man-pages/man1/ionice.1.html), [`getrlimit(2)`](https://man7.org/linux/man-pages/man2/getrlimit.2.html), [`acct(2)`](https://man7.org/linux/man-pages/man2/acct.2.html), and [`quota(1)`](https://man7.org/linux/man-pages/man1/quota.1.html)
- [`getrusage(2)`](https://man7.org/linux/man-pages/man2/getrusage.2.html) documents cumulative minor/major fault counts; [`pidstat(1)`](https://man7.org/linux/man-pages/man1/pidstat.1.html) documents interval rates.
- [Linux Pressure Stall Information](https://docs.kernel.org/accounting/psi.html)
- [Linux cgroup v2 documentation](https://docs.kernel.org/admin-guide/cgroup-v2.html) describes `memory.high`, `memory.max`, `memory.events`, and per-cgroup PSI.
