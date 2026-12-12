---
title: "TLB Shootdowns: Keeping Page Tables and CPUs Consistent"
category: "Operating System"
tags: ["memory", "tlb", "multiprocessor", "page-table"]
description: "Trace how the kernel invalidates stale translations across CPUs and why it must wait before reusing a frame."
sources:
  - title: "OSTEP, Chapter 19: Paging: Faster Translations (TLBs)"
    url: "https://pages.cs.wisc.edu/~remzi/OSTEP/vm-tlbs.pdf"
  - title: "Linux kernel documentation: Cache and TLB Flushing Under Linux"
    url: "https://docs.kernel.org/core-api/cachetlb.html"
  - title: "Linux kernel documentation: The TLB (x86)"
    url: "https://docs.kernel.org/arch/x86/tlb.html"
  - title: "Linux x86 TLB implementation"
    url: "https://github.com/torvalds/linux/blob/master/arch/x86/mm/tlb.c"
updated: 2026-10-29
translationKey: "operating-system/tlb-shootdown-and-address-space-switch"
---

A page table is state the kernel changes; a TLB is a recent translation cached by each CPU. They do not update together automatically. After a mapping changes, another CPU may still use the old physical address or permissions. The kernel must make every translation that could still be selected safe before it treats the new mapping as ready.

## Switching to another address space

Two processes can use the same virtual address while referring to different physical frames. If the TLB does not tag entries with an address space, a simple strategy is to clear old entries when switching page tables. The new process then incurs some TLB misses as it accesses its pages.

An ASID or PCID lets the TLB retain entries from multiple address spaces. Hardware matches both the identifier and virtual page number, so process A's `VPN 7` is not confused with process B's `VPN 7`. Identifiers are finite. When the kernel reuses one, it must ensure that an old entry can no longer be selected. Tags can reduce flushes during process switches, but they do not handle mapping changes within the same address space.

## Trace a mapping change on two CPUs

Assume 4 KiB pages. Two threads from process A are running on CPU 0 and CPU 1. Both TLBs contain `VPN 7 → PFN 12` with read/write permission. Address `0x7040` has VPN 7 and offset `0x040`, so it currently maps to `PFN 12 × 0x1000 + 0x040 = 0xC040`.

The kernel changes the PTE to `VPN 7 → PFN 33`, read-only. The address must now map to `0x21040`; changing the page table does not automatically erase the two cached translations:

| Step | Page table for A | CPU 0 TLB | CPU 1 TLB | Meaning |
| --- | --- | --- | --- | --- |
| Initially | `7 → 12`, read/write | `7 → 12`, read/write | `7 → 12`, read/write | Both CPUs use the old mapping |
| Kernel changes PTE | `7 → 33`, read-only | `7 → 12`, read/write | `7 → 12`, read/write | The TLBs have not learned that the PTE changed |
| Only CPU 0 invalidates | `7 → 33`, read-only | Old entry gone | `7 → 12`, read/write | CPU 1 can still write to `0xC040` |
| Invalidation completes | `7 → 33`, read-only | Miss, then load `7 → 33` | Miss, then load `7 → 33` | Both use the new frame and permissions |

If frame 12 has already been returned to the allocator and assigned to another process at step three, CPU 1 may continue accessing it through the stale entry. Updating the PTE and invalidating one CPU is therefore insufficient. The kernel must account for CPUs that could still hold the translation, then reuse the old frame only after it has ensured that none can use the stale mapping.

A **TLB shootdown** coordinates invalidation of translations on the relevant CPUs. An IPI is a common way to ask another CPU to perform a local invalidation, but it is not part of the definition: a kernel and architecture may instead use a broadcast mechanism or track mapping generations and defer a flush until just before the next use. Current Linux x86 has both IPI and hardware-broadcast paths; this is an implementation detail that can change across CPUs and kernel versions ([x86 TLB source](https://github.com/torvalds/linux/blob/master/arch/x86/mm/tlb.c)). Synchronization details depend on the architecture. The invariant is that no CPU can use the old translation after the kernel allows the old frame or permissions to be reclaimed.

## Linux limits a flush to the needed scope

Linux describes flush operations by scope: one address, a range, one address space, or the entire TLB. On an SMP system, the required effect must hold on CPUs that can use that address space. The kernel can avoid work on a CPU proven never to have run the address space; this is an optimization, not a weaker consistency requirement ([Linux: Cache and TLB Flushing](https://docs.kernel.org/core-api/cachetlb.html)).

Invalidating individual pages preserves unrelated TLB entries, but can take many operations for a large range. A broader flush is simpler for a sufficiently large range, but removes unrelated entries that then need to be refilled. Linux's x86 documentation says the choice also depends on range size, TLB contents, the number of levels, and microarchitecture; no single threshold is right for every CPU and workload ([Linux x86: The TLB](https://docs.kernel.org/arch/x86/tlb.html)). The cost is not just the invalidation instruction: a shootdown may also require other CPUs to coordinate and may cause misses afterward.

## Check your understanding

**The PTE now points to `PFN 33`; CPU 0 has invalidated, but CPU 1 still holds `VPN 7 → PFN 12`. Can the kernel give PFN 12 to another process yet?** No. CPU 1 can still hit the old entry and access frame 12. The kernel must invalidate that entry or ensure CPU 1 cannot use address space A until it performs a local flush. Only after that safety boundary can the frame be reused.

**CPU 1 is not currently running a thread from A. Does that prove A's entry has disappeared?** No. ASIDs or PCIDs can retain an entry after a thread switches to another process. The kernel needs to track CPUs that may hold the entry or use a generation mechanism that forces a flush before the next use. “Not running right now” is not enough.

**Is clearing the whole TLB always faster than invalidating individual pages?** No. A broad flush avoids many invalidation instructions for a large range, but discards unrelated entries. A narrow flush costs work per page and preserves the rest. The balance depends on the CPU and workload.

## Summary

- Page tables and TLBs are separate state; changing one does not update the other.
- When a mapping or permission changes, every CPU that could use the old translation must be brought to a safe state.
- Do not reuse an old physical frame while a stale translation can still reach it.
- ASID/PCID tags reduce flushes on address-space switches, but reused IDs and changed mappings still need handling.
- Flushing one page, a range, or the whole TLB is a performance trade-off that depends on the architecture and scope of the change.

## Further reading

For TLB hits, misses, ASIDs, and how translations are loaded, see [TLB: Accelerating Virtual Address Translation](/en/notes/operating-system/tlb-address-translation/). Then see [Demand Paging and Page Faults](/en/notes/operating-system/demand-paging-page-faults/) to connect mappings to a page's lifetime in RAM.
