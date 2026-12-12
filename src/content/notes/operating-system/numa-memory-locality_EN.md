---
title: "NUMA: CPUs, Memory Nodes, and Locality"
category: "Operating System"
tags: ["operating-system", "memory", "numa"]
description: "Trace page placement and thread execution on a NUMA machine to understand locality, first-touch, memory policies, and their limits."
sources:
  - title: "Linux kernel documentation: NUMA memory policy"
    url: "https://docs.kernel.org/admin-guide/mm/numa_memory_policy.html"
  - title: "Linux kernel documentation: Control Group v2 cpuset"
    url: "https://docs.kernel.org/admin-guide/cgroup-v2.html#cpuset"
  - title: "Linux man-pages: numactl(8)"
    url: "https://www.man7.org/linux/man-pages/man8/numactl.8.html"
  - title: "Linux man-pages: numastat(8)"
    url: "https://man7.org/linux/man-pages/man8/numastat.8.html"
updated: 2026-10-30
translationKey: "operating-system/numa-memory-locality"
---

On a machine with a small group of CPUs and RAM, every core accesses one memory system. As CPU counts and RAM grow, hardware designers may divide them into regions: each region has CPUs, a memory controller, and RAM close to it. The machine can still access RAM in another region, but it must communicate across an interconnect. This is **NUMA**, or non-uniform memory access.

A NUMA node is part of the memory topology; it does not necessarily mean one physical socket. Modern machines may expose multiple nodes within one socket, and a virtual machine may see a virtual topology different from its host. So the useful questions are not only “How many CPUs are there?” but also “Where is the thread running, where are its pages, and how does it access the data?”

## One local and one remote access

Assume a thread's CPU is on node 0. A page on node 0 is local to that thread; a page on node 1 is remote. Both addresses can be valid. The hardware paths differ: a local access reaches a nearby memory controller, while a remote access must communicate across the interconnect. Remote access often has higher latency or lower bandwidth, but the difference depends on the machine design and link load.

The kernel places physical pages, while the scheduler chooses a CPU for each thread. These decisions affect each other: if the scheduler moves a thread to another node while its pages stay in place, the thread can continue to run correctly but may access remote memory. NUMA is a locality and performance issue, not a kind of page fault or an access-permission restriction.

## Trace first-touch with eight pages

Use a two-node teaching model, with 4 KiB pages, two workers, and an eight-page anonymous array. Assume Linux's default local allocation applies, both nodes are allowed, memory is sufficient, and no other policy overrides it.

1. Worker A runs on node 0 and writes to all eight pages in order. Anonymous pages are allocated when touched, so the pages may be placed near node 0.
2. A then processes the first four pages on node 0: those accesses are local.
3. Worker B runs on node 1 and processes the last four pages. The data is still on node 0, so all four of B's pages are remote.

If instead both workers initialize the exact regions they will process—A writes pages 0–3 on node 0, and B writes pages 4–7 on node 1—the pages have a chance to be placed near their workers. This is the intuition behind **first-touch**: the CPU that causes the first page allocation can influence where the page is placed.

This does not guarantee that every page always stays on the node that first touched it. Linux memory policies, allowed nodes, memory pressure, page backing, and balancing mechanisms can change the result. First-touch fits workloads with stable worker-to-data partitions; it is less useful if threads frequently move between nodes or many workers access the whole array.

## What do memory policies change?

Linux provides policies that guide where pages should come from. A policy is an allocation rule within the nodes a task is allowed to use; it does not pin the thread to a CPU.

| Policy | What the kernel prefers | When it can help | Trade-off to check |
| --- | --- | --- | --- |
| Local/default | Try the node near the CPU performing the allocation; fallback may follow system rules | A thread mostly uses data that it initialized | A migrating thread may move away from its existing pages |
| Preferred | Prefer one node, then possibly try another if space is unavailable | A workload has a primary node but should retain fallback | Fallback data may have different locality |
| Bind | Restrict allocation to the specified node set | Resource isolation or tightly controlled placement is needed | If that set has insufficient memory, allocation may fail or encounter pressure |
| Interleave | Rotate pages across the selected nodes | A large array is read by many CPUs and bandwidth should be spread | Each CPU may access some remote pages |

Interleave does not mean “every access is local”; it spreads pages to avoid placing all data on one node. Preferred is not the same as bind: preferred can look elsewhere when its node cannot satisfy the allocation, while bind limits the allowed set. Similar policy names in different tools or operating systems do not prove that their implementations are identical.

## CPU affinity, memory policy, and cpusets

These three concepts are easy to conflate:

- **CPU affinity** limits the CPUs on which a thread may run.
- **Memory policy** describes which nodes should or may supply pages.
- A Linux cgroup **cpuset** limits the CPUs and memory nodes a group of tasks may use.

If memory is bound to node 1 but the cpuset only permits node 0, the effective set of nodes can constrain the policy. If a thread is pinned to node 1 while its pages are already on node 0, pinning does not automatically move all the data to node 1. CPU placement and page placement must be checked together. Changing policy for a running process also does not mean that every existing page has already moved.

## Measure before pinning threads

On Linux, numactl --hardware displays topology, and numactl --show displays the current process's policy. numastat provides per-node statistics; numastat -p PID shows a process's page distribution. /proc/PID/numa_maps provides information about mappings by region. Counters describe placement or allocation events as defined by the tool; they do not by themselves prove that remote access is slowing the workload.

Compare placement with runtime, latency, bandwidth, and how data is partitioned across threads. A single-threaded sequential benchmark may benefit from local placement, while a workload that reads a large array in parallel may use interleaving to take advantage of multiple memory controllers. Over-pinning also makes it harder for the scheduler to balance work, can leave a CPU idle while another thread waits, and may interfere with power management.

In a container, inspect the effective CPUs and memory nodes in its cpuset instead of assuming it can see the whole host. In a VM, the guest's NUMA topology may also differ from the host's; guest pinning does not directly reveal where the physical host page resides.

## Check your understanding

There are two nodes, each with its own nearby CPU and RAM. A thread on node 0 initializes eight pages; a thread on node 1 then reads only the last four. Under the Linux local-allocation assumption and with sufficient RAM, where is the data likely to be? What could improve locality if the two threads always process fixed halves?

**Answer:** The first writes by the node-0 thread may place all eight pages near node 0. The node-1 thread then reads all four of its pages remotely. Having each thread initialize the data it will process can help place each half near its node. The result still depends on policy, allowed nodes, and balancing mechanisms, so it must be measured.

CPU affinity has restricted a thread to node 1. Does that automatically move pages already on node 0 to node 1?

**Answer:** No. Affinity controls where the thread runs; it is not a page-migration command. Inspect placement and use an appropriate policy or migration mechanism if placement really needs to change.

## Sources checked

OSTEP Chapter 10 §§10.1–10.2 discusses cache affinity: a scheduler may keep a job near the CPU where it ran to benefit from locality. That gives a reason to care about execution placement, but it does not describe Linux NUMA page-placement policies. The local, preferred, bind, and interleave policies were checked against the kernel's [NUMA Memory Policy](https://docs.kernel.org/admin-guide/mm/numa_memory_policy.html) documentation. The distinction between memory policy and the allowed resource set follows the [cgroup v2 cpuset](https://docs.kernel.org/admin-guide/cgroup-v2.html#cpuset) documentation. Linux topology and statistics tools were checked in [numactl(8)](https://www.man7.org/linux/man-pages/man8/numactl.8.html) and [numastat(8)](https://man7.org/linux/man-pages/man8/numastat.8.html). Local and remote costs depend on hardware and load, so this article gives no fixed latency ratio.

## Further reading

[False sharing](../cache-coherence-false-sharing/) is another locality problem: two cores can make a cache line bounce back and forth even when each writes a separate variable. NUMA concerns page placement across nodes; false sharing concerns cache-line ownership across cores.
