---
title: "Page replacement, swap, and thrashing"
category: "Operating System"
tags: ["memory", "page replacement", "swap", "thrashing"]
description: "Understand how the kernel chooses pages to evict, when it writes pages to swap, and why a missing working set causes thrashing."
updated: 2026-10-29
translationKey: "operating-system/page-replacement-and-thrashing"
---

RAM is finite, and the total working sets of processes can exceed it. When the kernel needs a frame, it must decide which page should leave memory. **Page replacement** chooses a victim; if the page contains changes that cannot be recovered elsewhere, its contents may need to be written to swap or backing store before the frame is reused.

## Clean and dirty pages

A clean page has not changed relative to its recovery source, such as the original file. The kernel can discard the resident copy and read it again later. A dirty page contains changes not yet written to its backing store, which may be a file/page cache or swap. Before reusing the frame, the kernel must preserve the contents by writing them to backing store or using another mechanism; this does not mean the data is durable across power loss.

A dirty bit helps track writes, but file-cache and writeback details depend on the kernel/filesystem. Swap is part of virtual-memory strategy, not a simple way to make the machine behave as if it had more RAM at RAM speed.

### Batching pages into one write

When many dirty pages need to reach backing store, an OS can group them into a cluster and submit a larger transfer instead of issuing one small request per page. For example, eight pages × 4 KiB contain 32 KiB: if the I/O path supports it, the system can transfer the cluster in one request instead of eight 4 KiB requests. The byte count does not shrink; batching amortizes per-request setup and coordination. This is an arithmetic example, not a benchmark result.

Batching can reduce overhead, but waiting to form a cluster can leave pages pending writeback longer or delay reclaim. Batch size and submission timing are therefore tradeoffs that depend on the device and workload; one large transfer is not always faster. Combining requests does not make the data atomic or durable across power loss.

## Replacement policy and locality

The ideal OPT algorithm removes the page that will not be used for the longest time in the future, but the kernel cannot know the future. Real policies approximate using access history, page age, working sets, and system-wide pressure.

LRU is a useful model: a page not used recently may be less likely to be needed soon. Exact LRU for every access is expensive, so systems use approximations. Clock/second chance is a teaching example that uses a referenced bit to avoid evicting a recently used page.

Replacement effectiveness depends on **locality**. If a process alternates between two data regions larger than its RAM allowance, any policy may repeatedly load and evict pages. No replacement algorithm makes a working set larger than available resources fast.

### Victim scope: local or global?

Suppose a machine has eight frames: four hold pages for A and four for B. B is temporarily idle while A's working set grows from four pages to six. If each process can replace pages only inside a fixed allocation, A still lacks two frames even though B's four frames are idle. Local replacement provides a more predictable boundary, but a hard quota can leave resources unused while another process faults repeatedly.

With global replacement, the kernel can reclaim cold pages from B for A to borrow; when B runs again, it may fault to reload them. This uses RAM more flexibly, but it does not guarantee fairness: a process with a large footprint can make another process reload pages sooner. A system may combine global victim selection with quotas or resident-set limits; the choice depends on policy and workload goals.

## When to bring a page in: demand paging or prefetching

Replacement answers **which page leaves RAM**; a separate decision is **when to bring a page in**. OSTEP calls this the page-selection policy. With demand paging, the OS waits for the first access and then loads the page, so the process may wait for a page fault. Prefetching predicts an upcoming page and starts loading it earlier. For example, after a program executes code on page P, the next instructions may be on P+1; if loading P+1 finishes before execution needs it, the later access may avoid waiting for a page read.

A wrong prediction also has a cost: if a branch goes elsewhere and never uses P+1, the system spent I/O and occupied a frame for unneeded data; under memory pressure, that page may also displace useful data. Prefetching therefore helps only when the chance of use is high enough and resources are available; it does not guarantee that every adjacent page will be loaded ahead of time. The mechanics of demand paging and page faults are explained in the [page-fault note](/en/notes/operating-system/demand-paging-page-faults/).

**Check yourself:** the program has just executed page P, but its next branch usually skips P+1. Is prefetching P+1 certain to make it faster? **No:** if the page is never used, I/O and a frame are wasted, and a useful page might be displaced. Prefetching pays off only when the prediction is right and the page arrives in time.

## Working sets and thrashing

A working set is the set of pages a process actively needs over a period. To calculate one, choose a window of Δ memory references per process; Wᵢ(t, Δ) is the set of distinct VPNs in process i's most recent Δ references. The choice of Δ affects the result: a window that is too short may miss reuse separated by more references, while one that is too long retains pages from an earlier phase. See the [page-replacement note](/en/notes/operating-system/page-replacement-algorithms/) for constructing a sliding window from a trace.

Suppose applications have 10 frames available, excluding memory reserved for the kernel. In the current windows, A uses 6 pages and B uses 5 different pages, with no shared physical page:

| Process | Working set in the window | Model demand |
| --- | --- | ---: |
| A | A0–A5 | 6 frames |
| B | B0–B4 | 5 frames |
| Total | No shared pages | 11 frames |

The model estimates demand for 11 frames while only 10 are available, so the entire active page set cannot remain resident under these assumptions. Still, 11 > 10 does not by itself prove the machine is thrashing: part of a working set may not be used for a while. If both processes repeatedly revisit pages that were just evicted, faults and replacements recur; when paging consumes most of the time instead of application work, that is **thrashing**. Summed working sets estimate pressure; they do not always equal the true number of physical frames required. Two processes can map the same physical page, and summing each process separately would count that page twice. A working set also differs from a resident set: an actively needed page may not be resident and can fault, while a page still in RAM may have fallen outside the active window.

One response is admission control: reduce the number of concurrently running processes or temporarily defer some load so the remaining working sets fit. Some systems respond differently, such as using an OOM killer to relieve pressure quickly, but choosing and killing a process can disrupt users or active work. No page-replacement policy solves a persistent total working-set demand that exceeds RAM.

Possible signs include increased page faults and paging I/O, high latency, and lower or fluctuating CPU utilization. Not every machine using swap is thrashing: swap may hold cold pages while applications remain responsive.

## Swap is not a second RAM with the same properties

Swap gives the kernel a place to store less-active anonymous pages as memory pressure rises. Storage latency is many orders slower than RAM; frequent reads back from swap can make interactive work very slow. Actual performance depends on the device, workload, memory compression, and kernel policy.

Disabling swap does not always solve the problem. Under memory pressure, the kernel still needs to reclaim pages and may terminate processes or become less stable. Suitable swap size depends on workload and goals (hibernation has separate requirements); there is no universal ratio.

## Diagnose in order

1. Determine whether the whole machine or only one process is slow.
2. Observe available memory, RSS, page faults, and swap-in/swap-out over time.
3. Check for a workload spike or memory leak.
4. Identify processes holding many pages or creating high pressure.
5. Adjust workload, resource limits, or capacity after identifying the cause.

Linux tools display different metrics; one snapshot does not reveal a trend. Observe the interval in which the problem occurs.

## Summary

- Page replacement selects a page to free a frame.
- Dirty pages must be preserved in backing store before their frame is reused; this does not necessarily make them durable across power loss.
- Grouping dirty pages into a larger transfer may reduce I/O request count, but it does not reduce the bytes and may add waiting time.
- Local replacement creates an allocation boundary; global replacement is more flexible but does not guarantee fairness between processes.
- Swap holds less-active pages but is not as fast as RAM.
- Demand paging waits for an access; prefetching predicts the next page and may avoid waiting, but a wrong guess spends I/O and a frame.
- Thrashing occurs when the system continually pages because working sets do not fit available resources.
- Swap use alone does not prove a problem; inspect page-in/page-out and latency.

## Check your understanding

**Does a machine with swap necessarily have severe memory pressure?** No. It may hold cold pages there.

**A has 6 pages in its working set and B has 5 different pages, but only 10 frames are available. What can suspending B help with, and what does it trade away?** If A's working set stays the same and no pages are shared, its 6 pages can fit in RAM with less competition. B makes no progress while deferred; when it runs again, it may fault to reload its pages. Admission control allocates progress over time; it does not create more RAM.

**Is exact LRU always the kernel's policy?** No. It is a model; real systems use implementation-specific policies and heuristics.

**A needs two more frames while B holds four unused frames; what can a fixed quota cause?** A may keep faulting inside its allocation. Global replacement can let A borrow cold frames from B, but B may fault to reload them later.

**Does adding swap make random-access workloads as fast as adding RAM?** No. Swap adds capacity and helps handle pressure, but storage latency differs from RAM.

**What does batching eight 4 KiB pages into one 32 KiB transfer help with, and what does it not guarantee?** It may reduce the number of I/O requests, but the total data is still 32 KiB; batching alone guarantees neither atomicity, durability, nor higher speed for every workload.

## Read next

Connect this to [Demand paging and page faults](/en/notes/operating-system/demand-paging-page-faults/) to see how the kernel handles an individual page access.

## Sources checked

The primary source read was OSTEP in the PDF stored in `book-os-network`: chapter 21, PDF pages 241–248, covers page-in/page-out mechanisms and swap; chapter 22, PDF pages 263–264, discusses thrashing and admission control; chapter 23 §23.4, PDF pages 272–273, describes clean/dirty pages and clustering pages for writes. The note retains the broadly useful I/O-batching mechanism and excludes VAX/VMS-specific policy from the learning path. [The online OSTEP chapter 21](https://pages.cs.wisc.edu/~remzi/OSTEP/vm-beyondphys.pdf) is further reading. Replacement algorithms and workloads are covered in the [companion note](/en/notes/operating-system/page-replacement-algorithms/).
