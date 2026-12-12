---
title: "Load Average, CPU Utilization, and Runnable Tasks"
category: "Operating System"
tags: ["linux", "cpu", "monitoring"]
description: "Distinguish busy CPUs from load, observe runnable and blocked tasks, and find the actual bottleneck."
updated: 2026-10-30
translationKey: "operating-system/cpu-utilization-load-average-runnable"
---

CPU utilization roughly answers, “What percentage of the measurement interval were the cores doing work?” Load average answers a different question: “On average, how many tasks needed to run or were in an uninterruptible wait state?” Because the measurements differ, CPUs can be idle while load is high, or one core can be saturated while load average stays near 1.

## Which tasks contribute to Linux load average?

On Linux, load average is a smoothed average of scheduling entities in state R (running or runnable, meaning ready to run) and state D (uninterruptible sleep). D often appears while a task waits for I/O, but not every D-state task is necessarily waiting on a disk.

/proc/loadavg shows three averages over 1, 5, and 15 minutes. Its fourth field has the form runnable/total: the number of tasks currently runnable and the total number of scheduling entities that exist at the time of the read. Because the first three values are smoothed over time, they are not an exact snapshot of the current queue.

Load average is not divided by CPU count. A load of 4 on a machine with 4 logical CPUs and a load of 4 on a machine with 64 logical CPUs do not represent the same contention. Even load divided by CPU count is only a rough indicator: cores may differ in capacity, SMT shares resources, and a container may have only part of a CPU quota.

## Three situations that can look alike

Suppose a machine has four logical CPUs:

- One CPU-bound thread can keep one CPU near 100% while total machine CPU utilization is around 25%. Load average may stay near 1 if few other tasks are waiting to run.
- Eight runnable tasks can produce high load; with four CPUs of equal capacity, some tasks will wait for CPU. This is when run queue and latency are useful to inspect.
- Many D-state tasks can raise load while CPU utilization is low because they are waiting for an uninterruptible event. Look at the I/O path or device rather than only changing the CPU scheduler.

These numbers are a reasoning model, not an exact conversion. Load is a delayed average, CPU utilization is a time fraction over the measurement interval, and processing capacity also depends on quotas, steal time, interrupts, CPU frequency, and core type.

## Read tools as a chain of evidence

- uptime or top shows the three load averages; sample repeatedly to see a trend instead of drawing a conclusion from one line.
- vmstat 1 reports runnable tasks in column r, blocked tasks in b, CPU, swap, and context switches.
- mpstat -P ALL 1 shows per-CPU utilization; a whole-machine average can hide one saturated core.
- pidstat -u 1 helps identify CPU-consuming processes; process state and wait channels can help locate tasks that are waiting.
- /proc/pressure/cpu and /proc/pressure/io report time groups of tasks are delayed by CPU or I/O resource pressure.
- In cgroup v2, cpu.stat has throttling counters; an idle host CPU does not mean a container can run if its quota is exhausted.

When load rises, ask two separate questions: are many R-state tasks waiting for CPU, and where are D-state tasks stuck? Then compare application latency, per-core CPU, cgroup quota, I/O, and the time series.

## An investigation sequence

1. Record load average and when it started rising.
2. Use vmstat to see how r and b change across samples.
3. If r is high, identify which cores are busy and which processes use CPU; check cgroup throttling or VM steal time.
4. If b or the number of D-state tasks is high, inspect devices, filesystems, network storage, and wait channels.
5. Compare with request latency and the workload baseline before changing priority or scheduler policy.

Raising CPU priority does not resolve a request waiting for a disk. Increasing I/O queue depth does not resolve CPU saturation. Identify the state before choosing a remedy.

## Check your understanding

**Does a load average of 8 mean CPU is at 800%?** No. It is a smoothed count of R- and D-state tasks, not a CPU percentage.

**Can one core be 100% busy on a four-logical-CPU machine while total utilization is around 25%?** Yes.

**Does high load always mean insufficient CPU capacity?** No. D-state tasks waiting for I/O also contribute.

**Does a load average of 4 mean exactly four tasks are waiting right now?** No. It is a time average; the runnable/total field in /proc/loadavg is closer to the instantaneous state.

+**Reasoning exercise:** A four-logical-CPU host has a load average of 8, only 20% total CPU utilization, and vmstat shows one runnable task and six blocked tasks. Should you immediately conclude that the host needs more CPU cores?

**Answer:** No. One R-state task and many D-state tasks can produce high load while most CPU capacity is idle. First identify blocked tasks, their wait channels, and related devices or I/O; then inspect per-core CPU and quota. A persistently high runnable count or run queue would provide stronger evidence of CPU contention.

## Further reading

- [Resource Monitoring and Pressure](../linux-resource-monitoring-cgroups/) connects CPU, memory, I/O, and cgroup counters.
- [Cgroups for CPU, Memory, and PIDs](../linux-cgroups-cpu-memory-pids/) explains quota and throttling.
- [Namespaces and cgroups in containers](../container-namespaces-cgroups/) places resource limits in the runtime isolation model.

## References

- [proc_loadavg(5)](https://man7.org/linux/man-pages/man5/proc_loadavg.5.html), load averages and the current runnable count.
- [uptime(1)](https://www.man7.org/linux/man-pages/man1/uptime.1.html), R/D states and lack of CPU-count normalization.
- [Linux kernel: Pressure Stall Information](https://docs.kernel.org/accounting/psi.html), CPU and I/O resource stalls.
- [Linux kernel: CPU controller](https://docs.kernel.org/admin-guide/cgroup-v2.html#cpu), CPU quota and cgroup v2 counters.
