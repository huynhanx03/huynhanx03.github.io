---
title: "Cgroup v2: CPU, memory, and I/O limits for services"
category: "Operating System"
tags: ["linux", "cgroups", "systemd", "resources"]
description: "Read accounting and apply CPU, memory, I/O, and task policies through cgroup v2 and systemd."
updated: 2026-10-30
translationKey: "operating-system/linux-cgroups-cpu-memory-pids"
---

Cgroups organize processes into a hierarchy so the kernel can measure and distribute resources. A namespace answers what part of the system a process can see; a cgroup answers how many resources a workload may use and how much it is consuming. The mechanisms complement each other.

This note focuses on cgroup v2 and systemd-managed services. Each process belongs to one cgroup in a unified tree; parent limits affect descendants, and a child cannot override them. A controller must be supported by the kernel, listed in `cgroup.controllers`, and available in the hierarchy.

### Read the v1 and v2 diagrams

The diagrams differ in more than their layout. In cgroup v1, each controller group can have its own hierarchy: process A may belong to one CPU cgroup and a different memory cgroup. In cgroup v2, controllers share one hierarchy, so a process belongs to one cgroup in that tree; multiple controllers can govern the same cgroup.

| Question | cgroup v1 | cgroup v2 |
| --- | --- | --- |
| Structure | Multiple hierarchies can be separated by controller | One unified hierarchy |
| Where does one process belong? | One cgroup in each hierarchy attached to a controller | One cgroup in the unified tree; a process's threads stay together by default |
| Where is a controller enabled? | Depends on each controller's hierarchy and mount | The parent distributes controllers to children through `cgroup.subtree_control` |
| What does inspection show? | `/proc/PID/cgroup` may contain multiple controller paths | The unified entry commonly has the form `0::/path` |

A host during transition may use v1 and v2 hierarchies at the same time for different controllers; one controller is not bound to both at once. Do not infer the version from one file or assume every host uses the same mounts. Inspect `/proc/PID/cgroup`, `findmnt -t cgroup,cgroup2`, and systemd configuration to see the actual trees. The v1 and v2 configuration interfaces are not interchangeable by simply renaming files.

## Find a service's cgroup

The cgroup controller is a kernel feature; systemd commonly organizes and manages cgroups for services, scopes, and slices, but it is not required for cgroups to exist. Use `systemctl show service-name -p ControlGroup` to get a unit's path; `systemd-cgtop` compares resource use across the hierarchy. `/proc/PID/cgroup` shows a process's group. `cgroup.procs` lists PIDs, while `cgroup.threads` lists TIDs. By default, a process's threads stay in the same cgroup; cgroup v2 has threaded subtrees for distributing some controllers per thread when a workload needs it. Controller files under `/sys/fs/cgroup` expose detailed state, but on a systemd-managed host, set policy through unit properties/drop-ins or a supported runtime configuration instead of writing files that systemd is managing.

A child cgroup can use only controllers provided by its parent. Effective limits may therefore come from the current unit or a parent slice; a service's local configuration is not necessarily the resource it can actually use.

Linux also has process-level resource limits (`rlimit`). Cgroups are useful when you need to measure or control the combined resources of a group of processes, such as a service and its child processes.

## CPU: relative shares or a hard cap

| Policy | Cgroup v2 | Systemd | Meaning |
| --- | --- | --- | --- |
| Relative weight | `cpu.weight` | `CPUWeight=` | Divide CPU time proportionally among competing siblings; without competition, weight is not a reservation. |
| Quota | `cpu.max` | `CPUQuota=` | Cap aggregate CPU time over a period; the workload may be throttled while the host still has idle CPU. |

`cpu.weight` is a relative number, not a CPU percentage. Suppose two units are siblings in the same slice, both continuously need CPU, and neither is constrained by a quota, `cpuset`, or ancestor: `weight=200` versus `weight=100` gives the first unit roughly twice the CPU time while they compete. If the second unit is idle, the first may use more CPU; the value 200 does not reserve two cores.

`cpu.max` expresses a CPU budget over a period, with both values in microseconds. For example, `200000 100000` lets a cgroup consume at most 200,000 microseconds of CPU during each 100,000-microsecond wall-clock period. Averaged over time, that is a ceiling equivalent to two continuously busy CPUs; systemd's `CPUQuota=200%` sets this kind of limit. The default period is 100 ms and can be changed with `CPUQuotaPeriodSec=`.

Trace four workers that are always runnable on at least four allowed CPUs. In an idealized model with no competition, no quota burst, and equal CPU speed, they use a total of 200 ms of CPU after about 50 ms of wall time (`4 × 50 ms`). Once the period's budget is exhausted, the kernel throttles the workload until budget is replenished. A service can therefore run quickly for a short burst and then stall even while the host has idle CPUs. This calculation explains the mechanism; a real schedule can differ because of the effective CPU set, competition, how the kernel distributes runtime, and `cpu.max.burst` configuration.

A quota does not mean that the workload is guaranteed to use two CPUs in parallel: one thread runs on at most one CPU at a time. `AllowedCPUs=`/`cpuset` restricts which CPUs it can run on; the quota caps total CPU time. A parent slice may tighten the unit's effective limit further. Inspect both the unit and its ancestors.

`cpu.stat` records accumulated CPU time such as `usage_usec`; when the controller is active, tasks in the fair scheduling class also have `nr_periods`, `nr_throttled`, and `throttled_usec` for the cgroup's own quota. These counters accumulate, so take differences over an interval. This throttling group excludes limits inherited from ancestors; if the kernel provides `cpu.stat.local`, its `throttled_usec` reflects actual runqueue throttling, including throttling inherited from an ancestor. Check parent limits too, so you do not misdiagnose the source of throttling ([Linux cgroup v2](https://docs.kernel.org/admin-guide/cgroup-v2.html), [systemd resource control](https://www.freedesktop.org/software/systemd/man/latest/systemd.resource-control.html)).

## Memory: protect workloads, create pressure, then enforce a hard cap

`memory.current` measures memory charged to a cgroup; `memory.stat` classifies components such as anonymous memory, file cache, and kernel memory; `memory.events` records reclaim and OOM events. The files `memory.low`, `memory.min`, `memory.high`, and `memory.max` serve different purposes: the first two prioritize retaining memory already in use, while the latter two create pressure or limit usage.

| cgroup v2 | systemd | Behavior under memory pressure |
| --- | --- | --- |
| `memory.low` | `MemoryLow=` | Best-effort protection. The kernel reclaims from unprotected workloads first; if that memory is insufficient, it may still reclaim below `low`. |
| `memory.min` | `MemoryMin=` | Hard protection within the effective boundary: the kernel does not reclaim usage below it. If no reclaimable memory remains outside protected regions, the system may reach OOM. |
| `memory.high` | `MemoryHigh=` | Throttling threshold: exceeding it puts the workload under direct reclaim and slows it down. Exceeding `high` does not itself invoke the OOM killer, and usage may temporarily exceed the threshold. |
| `memory.max` | `MemoryMax=` | Final usage limit. The kernel reclaims first; if usage cannot be reduced, OOM handling may terminate tasks in the cgroup. Usage may temporarily exceed the limit in some circumstances. |

`low` and `min` are **reclaim protections**, not a private RAM allocation or a minimum usage target. Protection is hierarchical: a parent slice limits the total protection its child services can receive. When child settings request more than the parent allows, the kernel distributes protection according to each child's actual usage below its threshold; a service setting does not create extra RAM. Systemd also requires suitable allocations on ancestors for protection to take effect ([Linux cgroup v2](https://docs.kernel.org/admin-guide/cgroup-v2.html), [systemd resource control](https://www.freedesktop.org/software/systemd/man/latest/systemd.resource-control.html)).

For example, `services.slice` has `MemoryLow=6G`, while `api.service` and `batch.service` each set `MemoryLow=4G` and currently use 4 GiB. The children request 8 GiB of protection in total, but the parent allocates only 6 GiB. In a simple model where both children use the same amount, the effective protection is divided roughly 3 GiB each; neither service receives a private 4 GiB RAM allocation. Under pressure, the kernel preferentially reclaims usage above each effective low boundary. If there is not enough unprotected memory to reclaim, it may reclaim below `low`. With `memory.min`, the kernel tries to preserve protected usage, and OOM may occur instead of reclaiming that memory. Do not set total `MemoryMin=` protection above the amount of memory that can actually be protected.

`memory.events` and `memory.events.local` are cumulative counters, so compare before/after deltas during an incident. `memory.events` is hierarchical: it includes events from descendant cgroups; `.local` counts only events at the current cgroup. If `high` rises in `memory.events` but stays flat in `.local`, inspect child cgroups before blaming tasks directly in the unit.

The event names answer different questions. `low` rises when the kernel must reclaim below a protection boundary, often because protection is overcommitted. `high` counts times tasks are throttled and sent into direct reclaim after crossing `memory.high`; it can rise normally when this threshold is actively controlling usage. `max` counts attempts to exceed `memory.max`; it does not mean a process was killed. `oom` records an allocation reaching the limit and about to fail; `oom_kill` counts processes belonging to the cgroup killed by any OOM killer. Read event deltas alongside `memory.pressure`, `memory.current`, `memory.stat`, and ancestor limits. The kernel documents that `memory.high` causes reclaim/throttling but does not itself invoke the OOM killer; `memory.max` is the hard limit that can lead to OOM ([cgroup v2 memory controller](https://docs.kernel.org/admin-guide/cgroup-v2.html)).

**Illustrative diagnostic trace:** `api.service` has `memory.high=2 GiB` and `memory.max=3 GiB`. Over 10 seconds, `memory.current` stays around 2.1 GiB; `memory.events.local` changes from `high=12, max=0, oom=0, oom_kill=0` to `high=87, max=0, oom=0, oom_kill=0`; the service's `memory.pressure` rises, while the host has 6 GiB of `MemAvailable` and low system memory PSI. A reasonable conclusion is that the service is doing direct reclaim because of its `high` boundary even though the host is not out of RAM; the current evidence does not show a `max` breach or OOM. These values are constructed for explanation, not measured on a real machine. Inspect `memory.stat` to see which anon/file/kernel component is growing and check parent limits before changing the workload or policy. Do not raise `memory.max` merely because `high` increased: the two thresholds serve different purposes.

## I/O: accounting, relative weight, and per-device limits

`io.stat` records activity by device; `io.weight` divides relative priority when cgroups compete; `io.max` can limit bytes per second or IOPS by device. In systemd, `IOAccounting=`, `IOWeight=`, `IOReadBandwidthMax=`, `IOWriteBandwidthMax=`, `IOReadIOPSMax=`, and `IOWriteIOPSMax=` map to corresponding policies on the unified hierarchy.

A weight divides resources relatively; it is not a fixed bandwidth. A maximum can throttle a workload even while the device is idle. Device mapping through complex filesystems, RAID, or volume managers may not be simple; verify the actual device before setting a policy.

## Limit the number of tasks

`pids.current` counts tasks in a cgroup and `pids.max` sets the maximum. The kernel counts tasks/threads, not just the process IDs shown in a process table; a multithreaded process consumes several task slots. Systemd exposes `TasksMax=`. Reaching the limit can make new process/thread creation fail even if CPU and RAM are available.

## Read hierarchy and pressure

`cgroup.controllers` lists controllers that can be enabled at a node; `cgroup.subtree_control` is the kernel interface for enabling controllers for descendants. When systemd manages the hierarchy, let it enable controllers according to unit properties. Per-cgroup counters such as `cpu.stat`, `memory.current`, `memory.events`, and `io.stat` explain use; `cpu.pressure`, `memory.pressure`, and `io.pressure` show how tasks are stalled.

To investigate a slow service:

1. Get the unit's ControlGroup and inspect its limits and those of its parent slice.
2. Compare cgroup `cpu.stat`, memory counters, `io.stat`, and PSI with host-level metrics.
3. Check for quota throttling, memory reclaim/OOM, or an I/O cap.
4. Change one property on a representative service, measure latency/throughput again, then consider broader use.

Do not set quotas below the workload's baseline startup/shutdown or burst needs if the service must remain responsive. A limit may protect the host from one workload while turning otherwise idle host capacity into latency for that workload.

## Check your understanding

**Does `CPUWeight=100` guarantee that a unit gets 100% of the CPU?** No. It is a relative weight among competing siblings.

**Does `cpu.max = 200000 100000` pin a service to two cores?** No. It is a budget equivalent to at most two continuously busy CPUs on average. Four workers running in parallel on four CPUs can exhaust it after about 50 ms in the idealized model, then be throttled for the rest of the period; `AllowedCPUs=` restricts the set of CPUs on which they may run.

**Can a service be OOM-killed while the host still has RAM?** Yes. The unit may have reached a `MemoryMax` below the host's remaining memory.

**Two services each set `MemoryLow=4G` and use the same amount, but their parent slice has `MemoryLow=6G`. Is each service protected for the full 4 GiB?** No. A child’s protection is capped by ancestor allocations; in the symmetric model, effective protection is divided roughly 3 GiB per service. This is not reserved RAM either.

**Do `memory.low` and `memory.min` behave the same when no other memory can be reclaimed?** No. `low` is best-effort and may still be reclaimed; `min` is hard protection within its effective boundary, so a shortage outside that region may lead to OOM.

**Does `pids.max` count processes but not threads?** No. The controller counts tasks; multiple threads in one process use multiple slots.

**In the cgroup v1 diagram, can a process belong to CPU cgroup A and memory cgroup B at once?** Yes, because controllers can use separate hierarchies. In the unified v2 tree, the process has one cgroup location, where CPU and memory policies can both be applied.

## Read next

[Linux resource monitoring: CPU, memory, and I/O](../linux-resource-monitoring-cgroups/) explains host-level measurements and how to connect them to a cgroup.

## References

- [Linux cgroup v2 documentation](https://docs.kernel.org/admin-guide/cgroup-v2.html)
- [Linux Pressure Stall Information](https://docs.kernel.org/accounting/psi.html)
- [systemd resource control](https://www.freedesktop.org/software/systemd/man/latest/systemd.resource-control.html)
- [`systemd-cgtop(1)`](https://www.freedesktop.org/software/systemd/man/latest/systemd-cgtop.html)
