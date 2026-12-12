---
title: "Memory Fragmentation, Compaction, and Huge Pages"
category: "Operating System"
tags: ["operating-system", "memory", "linux"]
description: "Distinguish contiguous virtual regions from contiguous physical pages, trace compaction, and weigh the benefits and costs of huge pages."
sources:
  - title: "OSTEP, Chapter 20: Beyond Physical Memory"
    url: "https://pages.cs.wisc.edu/~remzi/OSTEP/vm-beyondphys.pdf"
  - title: "Linux kernel documentation: Concepts overview"
    url: "https://docs.kernel.org/admin-guide/mm/concepts.html"
  - title: "Linux kernel documentation: Transparent Hugepage Support"
    url: "https://docs.kernel.org/admin-guide/mm/transhuge.html"
  - title: "Linux kernel documentation: HugeTLB Pages"
    url: "https://docs.kernel.org/admin-guide/mm/hugetlbpage.html"
  - title: "Linux man-pages: /proc/buddyinfo"
    url: "https://www.man7.org/linux/man-pages/man5/proc_buddyinfo.5.html"
updated: 2026-10-30
translationKey: "operating-system/memory-fragmentation-compaction"
---

A process can see one continuous virtual region even when its physical pages are scattered through RAM. The hardware and kernel translate each page, so most ordinary allocations do not need one physically adjacent RAM range. Some requests, however—such as a large page or certain device buffers—need several physical pages next to one another. In that case, the total number of free bytes does not answer whether the request can be satisfied.

We need to separate two problems that are both often called **fragmentation**:

- In a program's heap, gaps between live objects can make it difficult for an allocator to find one large enough region. This is fragmentation at the allocator layer.
- In physical RAM, free pages may be split into many ranges by pages still in use. The kernel may lack a large contiguous block even if the total number of free pages seems sufficient.

The two problems both concern where free space is located, but they are not the same. A heap region can be contiguous in a process's virtual addresses while the physical pages beneath it remain scattered. See [free-space management](../free-space-management/) to follow how an allocator finds and combines gaps in the heap.

## Why can total free RAM be misleading?

Assume a machine uses 4 KiB base pages and needs a 2 MiB page. In this example, the request needs 512 adjacent base pages because 2 MiB / 4 KiB = 512. There may be more than 512 free pages across the machine, yet no run of 512 adjacent pages. The large request can still fail or fall back even though the total number of free pages is sufficient arithmetically.

Linux uses the buddy allocator to manage page blocks by order. **Order 0** is one base page; **order 1** is two adjacent pages; each next order doubles the previous block size. Under the 4 KiB assumption above, a 2 MiB block is order 9: 2⁹ = 512 pages. Order describes the number of physically contiguous pages in a block, not an arbitrary virtual-address region.

### Follow a block before and after compaction

Suppose there are enough free pages, but pages still in use separate them. Before moving anything, the largest contiguous free range has only 128 pages, so no order-9 block exists. If most occupied pages are movable, the kernel can relocate them and group the free pages together. If a page pinned by a device or another unmovable page blocks the range, compaction may fail to create a 512-page block.

This is an explanatory model, not a trace of actual kernel addresses. It shows why “3 MiB of RAM remains free” is not enough to conclude that a 2 MiB page can be allocated: we also need to know where free pages are, in which zone/node they reside, and whether pages in the way can move.

## Reclaim frees pages; compaction rearranges them

**Reclaim** tries to recover pages that are in use: a clean file page can be discarded and read again later, a dirty page must be written back, and an anonymous page may be swapped according to policy. A page being discarded must have a way to recover its data or must first be saved.

**Compaction** tries to preserve data while moving pages that can move. In the Linux model, a scanner looks for free pages and movable pages to create larger contiguous ranges within a zone. The kernel may do this in the background through kcompactd or synchronously when an allocation needs a large block. The two mechanisms can work together: reclaim creates more free pages, then compaction groups them into a contiguous block.

Moving pages costs CPU time and may require updating mappings, coordinating access, and handling TLB state. If compaction runs on the allocation path, a process may have to wait; background compaction uses CPU and memory bandwidth even before a large request arrives. Pinned pages, some kernel regions, and zone constraints can limit movement. Compaction can reduce one kind of fragmentation when conditions allow; it does not make every page movable.

## Huge pages change both translation and allocation costs

A large page lets one TLB entry cover more bytes. In the 4 KiB/2 MiB example, one 2 MiB page covers the same data as 512 base pages. That can reduce the number of translation entries needed for a large working set. Actual page sizes and measured benefits depend on CPU architecture, TLB design, and workload; not every application is limited by its TLB.

Large pages have trade-offs too. If a program touches only a small part of a page, the remainder can be wasted; large blocks are harder to allocate and may trigger compaction on a running workload. Allocating or clearing a large page takes more work than handling one base page. With copy-on-write, the kernel may split a mapping or perform work on a larger page; details depend on page type, architecture, and kernel. Do not assume that every COW write copies exactly 2 MiB, or that it always copies only 4 KiB.

Linux has two main approaches to distinguish:

| Mechanism | Who decides? | Benefit | Cost or limit |
| --- | --- | --- | --- |
| Transparent Huge Pages (THP) | The kernel may allocate a large page, collapse smaller pages into one, or fall back to smaller pages according to policy | An application can use large pages without managing a pool for every allocation | Policy and sizes depend on kernel/architecture; compaction, footprint, and latency can change |
| hugetlb | An administrator/application configures a pool or explicitly requests huge pages | Placement and pool size are more controllable | Resources must be managed in advance; unused reserved pages may not serve ordinary allocations |

Newer kernels may also support multi-size THP: pages larger than the base page but smaller than traditional huge-page sizes. So “THP always means 2 MiB” is not a general rule. THP may also fall back to smaller pages when a large one cannot be created; requesting THP does not automatically mean the application fails if a large page is unavailable.

## Read the counters without jumping to a conclusion

On Linux, /proc/buddyinfo reports free blocks by order, node, and zone. A high-order column of zero suggests that the zone has no contiguous block of that size at the time of the snapshot; it does not explain every cause or predict the next allocation. /proc/vmstat has compaction counters such as compact_stall, compact_success, and compact_fail on supported kernels; compare how they change over time instead of relying on one cumulative value. THP has its own counters and state under sysfs.

Compare these values with the request type, application latency, memory pressure, and NUMA node. Free memory on another node may not satisfy an allocation constrained to the current node. Also avoid enabling or disabling THP based on one snapshot: measure a representative workload, including latency spikes, throughput, footprint, and COW behavior.

## Check your understanding

With 4 KiB base pages and a 2 MiB target block, how many adjacent base pages are needed, and what is the corresponding order?

**Answer:** 2 MiB / 4 KiB = 512 pages. Since 512 = 2⁹, it is an order-9 block in this model. If 700 pages are free but scattered, the request can still lack a contiguous block. Compaction may group them if the pages in the way are movable; THP may also fall back according to policy.

Why does a continuous 2 MiB virtual address range not prove that RAM has 2 MiB of physically adjacent memory?

**Answer:** Paging can map 512 scattered physical pages into one continuous virtual region. Only when a particular request requires one contiguous physical block, as in this huge-page example, does the layout of free physical pages determine whether it can be allocated.

## Sources checked

OSTEP Chapter 20 §20.1, supplied PDF pp. 226–228, explains the trade-offs among page size, internal fragmentation, page-table size, and TLB coverage. Linux compaction and huge-page behavior were added from the kernel documentation for [memory concepts](https://docs.kernel.org/admin-guide/mm/concepts.html), [THP](https://docs.kernel.org/admin-guide/mm/transhuge.html), and [HugeTLB](https://docs.kernel.org/admin-guide/mm/hugetlbpage.html); order and /proc/buddyinfo semantics were checked against [proc_buddyinfo(5)](https://www.man7.org/linux/man-pages/man5/proc_buddyinfo.5.html). The 4 KiB/2 MiB example is a common model for calculation, not a size supported by every architecture.

## Further reading

[NUMA and locality](../numa-memory-locality/) explains why the node containing a page matters, not just whether pages are contiguous. [Swap and memory pressure](../swap-memory-pressure-oom/) explains reclaiming or storing pages under RAM pressure; reclaim and compaction solve different problems.
