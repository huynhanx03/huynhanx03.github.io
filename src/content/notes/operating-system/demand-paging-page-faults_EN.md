---
title: "Demand paging and page faults: loading data when needed"
category: "Operating System"
tags: ["memory", "demand paging", "page fault", "virtual memory"]
description: "Follow a valid page fault from the trap into the kernel until the process resumes, and distinguish it from an invalid access."
updated: 2026-10-29
translationKey: "operating-system/demand-paging-page-faults"
---

A program's entire data set does not need to be loaded into RAM before it runs. The OS can set up an address space and bring a page into RAM only when the program touches it. This is called **demand paging**.

The first access to a nonresident page causes a **page fault**. The name sounds like an error, but a page fault is a hardware event reported to the kernel; it may be a normal part of demand paging or an invalid access.

## The path of a valid page fault

1. The CPU generates a virtual address and the MMU detects that its mapping is not in RAM.
2. The CPU stops the current execution flow and enters the kernel with information about the address and cause.
3. The kernel checks that the address belongs to a valid region and that the operation has the right permissions.
4. If valid, the kernel obtains the contents: it may allocate and zero a frame before exposing it to the process, read from a mapped file, or bring a page from backing storage into RAM.
5. The kernel updates the page table, may refresh address-translation state, and lets the faulting instruction run again.

If the address is outside a valid mapping or the operation violates that region's logical permissions, the kernel cannot fix it by loading a page. Temporarily stricter hardware permissions, such as marking a copy-on-write page read-only, can instead represent a condition the handler can resolve. It reports an error to the process, commonly leading to a signal/exception such as a segmentation fault on Unix-like systems. The signal's name does not describe the paging mechanism underneath.

## One address, three different paths

Use a teaching model with a hardware-managed TLB and 4 KiB pages. Process P reads virtual address `0x3123`: VPN 3, offset `0x123` (291 bytes). Assume P may read this page, the TLB has no entry, and its PTE says `present=0`; the OS records the page's backing location as swap slot 17. These bits/states are a model, not a universal PTE layout.

1. The TLB miss leads to a PTE lookup. Because the page is valid but nonresident, the CPU enters the page-fault handler; a TLB miss alone is not a page fault.
2. The kernel obtains free frame 9 and requests a read from slot 17 into that frame. While I/O is incomplete, P is blocked; the scheduler may run ready process Q. The CPU need not spin waiting for P.
3. On I/O completion, the kernel records PFN 9 and present state in the mapping, makes translation state consistent, and makes it possible for P to run again. Blocked → ready does not mean P is selected immediately.
4. When P retries the instruction, hardware may need another PTE lookup to fill the TLB. The physical address is `9 × 4096 + 291 = 37155 = 0x9123`; the instruction can now read the required byte.

Change only the initial PTE to `present=1, PFN=9`: there is still a TLB miss, but hardware obtains the mapping from the PTE without reading swap or blocking P. Change only the address to a region P may not read: the handler must not arbitrarily load a page to permit access. **Valid** concerns the process's address space and permissions; **present** concerns whether the page currently occupies a RAM frame. They answer different questions.

In this model, validity and presence are separate attributes. Real machines also rely on OS mapping metadata to identify permissions and backing; a single hardware bit does not tell you whether a page is swapped out, awaits zero-fill, or represents an invalid access.

## Why must the instruction run again?

The instruction stops before completing its memory access. Once the kernel creates the necessary mapping, the CPU can retry it as if waiting for the page were part of servicing that access. If the kernel records the wrong state or resumes before the data is ready, the program observes an incorrect result.

This is a contract between hardware and operating system: hardware detects a special condition; the kernel decides whether it can handle it or must report an error; then state is restored so execution can continue or terminate.

## File-backed and anonymous pages

A page may be backed by a file: the kernel reads the corresponding contents when needed, and a clean page can be read from the file again after eviction. Anonymous regions such as heap or stack usually have no source file; the kernel may create a zero-filled page and use swap to preserve contents temporarily when needed.

### Demand-zero: allocate and clear a page only when touched

Suppose an anonymous range has 100 pages but the program accesses only three. With demand-zero, the kernel can record the valid range without allocating physical frames for the untouched pages. The first valid access faults; the kernel allocates a frame, clears its old contents to zero before mapping it for the process, and retries the instruction. Clearing prevents the new process from reading data left by the frame's previous owner. If the other 97 pages are never touched, their frame allocation and clearing can be avoided; for pages that are used, the cost moves to first touch.

### Copy-on-write: copy on the first write

Copy-on-write lets multiple processes initially read the same physical page through read-only mappings. If one process tries to write, a protection fault tells the kernel to split the mapping: it allocates a frame, copies the contents, updates the writer's mapping, and retries the instruction. Shared reads need no copy. Thus, `fork` can avoid copying all memory immediately; the cost appears only for pages that are actually written.

## Page replacement and dirty pages

If RAM is short, the kernel may choose a less-needed page to free a frame. A clean page can be discarded if its contents can be recovered from a file; a dirty page must be written back before the frame is reused. Modern replacement policies consider access history and other factors; do not assume the system always uses a simple ideal LRU algorithm.

If processes repeatedly need pages that were just evicted, the machine reads and writes pages excessively. This is **thrashing**: the CPU may do little useful work while memory I/O remains busy.

## Keep spare frames instead of waiting for RAM to run out

The example already had free frame 9. Without a free frame, the fault path must also wait for reclamation: choose a victim, preserve contents that must survive, then reuse its frame. This can add a write before the read of P's required page. A clean page with a suitable recovery source avoids that write; not every victim has the same cost.

OSTEP §21.6 describes background reclamation with two thresholds: wake a page daemon when free frames fall below a low watermark; reclaim until reaching a high watermark, then sleep. For an illustrative `low=2`, `high=5`, and only 1 free frame, the daemon must release another 4 frames if no new allocation intervenes. The two thresholds provide a buffer against waking/sleeping after each frame, while grouping writes can reduce I/O overhead. In return, background reclamation consumes resources and may evict a page that will soon be needed again. This is a conceptual model, not universal kernel threshold names or values.

**Change one condition:** While the daemon frees 4 frames, another process allocates 2. Has the daemon reached the high watermark? **No:** `1 + 4 - 2 = 3`, still below 5. The stopping condition depends on currently free frames, not the number evicted. If reclamation cannot keep up, a fault may still wait; background work does not remove RAM's capacity limit.

## A page fault does not mean the machine is failing

A new program can cause page faults to load code/data on demand. Counting total faults without distinguishing minor/major faults or access types can mislead. A fault served from RAM or file cache costs differently from one that must read a storage device.

When diagnosing slowness, inspect fault frequency and type, RAM, working set, and disk I/O together. A program's initial faults may be normal; persistent faults from insufficient RAM need further investigation.

## Summary

- Demand paging loads or creates a page when a program accesses it.
- A page fault is a trap for the kernel to handle, not automatically a program error.
- The kernel validates region and permissions, obtains data, updates the mapping, then resumes or reports an error.
- Demand-zero defers frame allocation and clearing until first touch; clearing prevents another process's old contents from leaking.
- Copy-on-write allows shared reads first and copies a page only when it is written.
- A page may be file-backed, anonymous, copy-on-write, or need swap backing.
- A high fault rate can cause thrashing; classify and measure before concluding.

## Check your understanding

**Does every page fault crash the program?** No. The kernel normally handles many faults.

**Does copy-on-write copy all memory immediately at `fork`?** Usually not. Pages are shared first and copied on write according to the mechanism.

**Why must the kernel clear a frame before demand-zero exposes it to a process?** So the process cannot read bytes left by the frame's previous owner. If a page is never touched, the OS may avoid allocating and clearing its frame.

**Can a clean resident page always be discarded immediately?** If a suitable source can restore it, it can be discarded, but victim selection depends on kernel policy and workload.

## Sources checked

[OSTEP, Beyond Physical Memory: Mechanisms](https://pages.cs.wisc.edu/~remzi/OSTEP/vm-beyondphys.pdf), §21.1–21.7, supplied PDF pages 241–248, chapter-local pages 1–8; Figures 21.2–21.3 separate hardware control flow from the handler. §23.5, PDF pages 273–274, explains demand-zero, zeroing for isolation, and COW. Addresses, slots, and thresholds here are original examples for hand calculation, not measurements of an OS.

## Read next

Read [Page fault types and copy-on-write](../page-fault-types-and-copy-on-write/) to distinguish minor/major handling on Linux; [Linux resource monitoring](../linux-resource-monitoring-cgroups/) shows how to read the counters alongside I/O and memory pressure. The Memory topic continues with how the OS chooses pages to retain, uses swap, and detects memory pressure.
