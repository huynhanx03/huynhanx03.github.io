---
title: "The TLB: speeding up virtual address translation"
category: "Operating System"
tags: ["memory", "tlb", "paging", "mmu"]
description: "Understand the TLB, address translation alongside the L1 cache, TLB misses, and locality."
sources:
  - title: "Linux kernel documentation: Process Addresses"
    url: "https://docs.kernel.org/mm/process_addrs.html"
  - title: "MIPS R4000 Microprocessor User's Manual, second edition"
    url: "https://minnie.tuhs.org/CompArch/Resources/R4400_Uman_book_Ed2.pdf"
  - title: "A Survey on the Interaction Between Caching, Translation and Protection"
    url: "https://cgi.cse.unsw.edu.au/~cs9242/papers/Wiggins_03:tr.pdf"
updated: 2026-10-29
translationKey: "operating-system/tlb-address-translation"
---

Page tables translate virtual addresses, but walking through several levels can require multiple memory reads. If every instruction fetch also required reading page tables from RAM, translation itself would add substantial delay.

CPUs commonly use a **Translation Lookaside Buffer (TLB)**, a small cache of recently used virtual-page-to-frame mappings. The TLB does not replace the page table; it keeps recent lookup results so the MMU can find them faster.

## TLB hit and TLB miss

When the CPU produces a virtual address:

1. The MMU checks the TLB using relevant address fields, such as the virtual page number and address-space identifier.
2. If a valid entry with appropriate permissions is found (**TLB hit**), the MMU can obtain the frame without walking the page table in RAM.
3. If it is absent (**TLB miss**), hardware may walk the page table or trap into the kernel, depending on the architecture.
4. After finding the mapping, the entry may be installed in the TLB for reuse.

A TLB miss does not mean the data is absent from RAM. It may only mean the translation is not cached. A page fault can occur if the page is nonresident or access permissions are invalid. This distinction matters when interpreting performance measurements.

## TLB locality

The TLB benefits from two kinds of locality. **Temporal locality** means a page used recently is likely to be used again soon, as in a loop over the same data. **Spatial locality** means that after accessing one address, a program often accesses nearby addresses; consecutive array elements can share a page. For example, ten 4-byte integers beginning at offset 4 in a 16-byte page touch three pages: the first access to each page may miss, while later elements in that page may hit. Repeating the scan while mappings remain in the TLB can make all accesses hit.

If a working set contains more pages than the TLB can hold, entries are continually replaced and misses rise. Thus, the number of pages covered by the TLB affects random-access performance. Larger pages can increase coverage, at the cost of more fragmentation and coarser management.

When a new entry is installed, an old one may need replacement. LRU uses the idea that a long-unused entry may be less useful; random replacement is simpler and can sometimes avoid poor LRU behavior in cyclic scans over slightly more pages than the TLB holds.

## Count hits yourself and identify the assumptions

Make the earlier array concrete: `a[0]` is at address 100, each element is 4 bytes, and pages are 16 bytes. Count only array loads. The initially empty fully associative TLB has at least 3 entries available for these pages, with no competing mapping evictions; all pages are resident and readable.

| Elements | First-byte addresses | VPN | TLB results on the first scan |
| --- | --- | --- | --- |
| a[0], a[1], a[2] | 100, 104, 108 | 6 | miss, hit, hit |
| a[3], a[4], a[5], a[6] | 112, 116, 120, 124 | 7 | miss, hit, hit, hit |
| a[7], a[8], a[9] | 128, 132, 136 | 8 | miss, hit, hit |

There are 3 misses and 7 hits, giving a 70% hit rate. A first scan does not mean every reference misses: one translation serves several elements in a page. The second scan can hit all 10 if entries remain; TLB residency is a different assumption from data residency in RAM.

With only 2 fully associative entries and LRU replacement, the next sequential scan still misses at the first element on each of pages 6, 7, 8: before it starts, entries hold 7 and 8; accessing 6 evicts 7, accessing 7 evicts 8, and accessing 8 misses again. Remaining loads in each page still hit. With a different pattern, `6, 7, 8, 6, 7, 8`, reading only one element per page each time, a 2-entry LRU TLB misses on every reference although all data stays in RAM. This is a coverage limit, not swap-driven thrashing.

**Change the alignment:** Keep ten 4-byte integers but start at address 112 with 16-byte pages. How many compulsory misses occur with a sufficiently large empty TLB? **Three:** page 7 holds 4 elements, page 8 holds 4, and page 9 holds 2. The hit rate remains 7/10. Alignment changes grouping but does not reduce the page count in this case; count both the first and last byte of the range.

## Who handles a TLB miss?

Depending on the architecture, hardware may walk the page table and load the translation, or raise an exception for the kernel. With a software-managed TLB, a handler looks up the page table, writes an entry using a privileged instruction, and resumes the instruction that missed. This differs from an ordinary system call, which normally continues after the trapping instruction. The handler must avoid causing repeated misses itself; some architectures reserve fixed mappings for handler code and data.

A TLB entry commonly stores a VPN, PFN, permissions, and some state bits; a small fully associative TLB may compare the VPN against entries in parallel. The TLB valid bit says whether the cached entry can be used. On many architectures, a PTE present/valid bit says that the page currently has a usable mapping in RAM; the kernel also tracks virtual-memory-area metadata (a VMA on Linux) to decide whether the address is valid for the process. Bit names and exact meanings vary by architecture, so a TLB's “valid” bit should not be confused with whether an entire address range is valid ([Linux: Process Addresses](https://docs.kernel.org/mm/process_addrs.html)).

### Follow one memory access

Suppose a process reads a virtual address. Trace the access through these four branches:

1. **The TLB has a translation and read permission is granted:** the MMU combines the PFN with the page offset and continues the load. This address needs no page-table lookup.
2. **The TLB misses, but the page table has a present mapping with suitable permission:** hardware walks the page table or the kernel looks it up, depending on the architecture, installs the translation in the TLB, and retries the instruction. This is a refill miss; the data can still be in RAM, so no disk-backed page fault is needed.
3. **There is no resident mapping, or the access needs kernel handling:** the CPU enters a page-fault or exception path. On Linux, the kernel checks the address and the requested read, write, or execute operation against the VMA. If the region is valid, it may create a zero-filled page, read a page from a file or swap, or resolve copy-on-write. After updating the mapping, it retries the instruction.
4. **The address is outside a valid region or the operation is permanently disallowed:** the kernel cannot repair the mapping to permit the access and commonly sends `SIGSEGV` to the process.

A “page fault” therefore does not mean “the program is broken”: demand paging and a first write to a copy-on-write page can both fault and then be handled successfully. A TLB miss may need only a translation refill. Hardware behavior and exception names vary by architecture; on Linux, VMAs help distinguish regions a process may use from pages currently resident in RAM. See [Demand paging and page faults](/en/notes/operating-system/demand-paging-page-faults/) for the separate steps that obtain page contents and resume the process ([Linux: Page Tables](https://docs.kernel.org/mm/page_tables.html)).

### One concrete TLB entry: MIPS R4000

OSTEP's R4000 example shows that hardware may store more than one translation in an entry. In 32-bit R4000 mode, one entry pairs two adjacent pages: `EntryLo0` holds the even page's mapping and `EntryLo1` the odd page's; `VPN2` is the VPN divided by two, identifying the pair. With 4 KiB pages, the offset is 12 bits, the 32-bit address VPN is 20 bits, and `VPN2` is 19 bits. The manual describes a 128-bit 32-bit-mode entry; this layout is specific to the R4000 family, not a required format for all TLBs.

Each half-entry has a 24-bit PFN, three `C` bits for cache/coherency attributes, `D`, `V`, and one `G` bit; the pair also carries an 8-bit ASID. `V` says whether that half-mapping is valid. In the R4000, setting `D` permits writes—its name “dirty” can be confused with a cache's dirty state, so do not treat it as a universal dirty-bit definition. If both `G` bits are set, the TLB ignores the ASID during matching; otherwise the VPN2 must match with the correct ASID. This lets one entry carry two PFNs for adjacent pages while keeping process address spaces distinct. A 24-bit PFN plus a 12-bit offset gives the R4000 format support for 36-bit physical addresses; an actual machine may have less RAM. The fields and lookup behavior are cross-checked against the [MIPS R4000 Microprocessor User's Manual, “Format of a TLB Entry” and “EntryLo0/EntryLo1”](https://minnie.tuhs.org/CompArch/Resources/R4400_Uman_book_Ed2.pdf).

A loop over a large memory region can touch many pages even if it reads only one element per page. Larger pages can reduce the number of translations required, but trade off fragmentation, allocation flexibility, and management. No setting is best for every workload.

## TLBs and context switches

Two processes can use the same virtual address with different mappings. A simple solution is to flush the TLB when switching page tables; the new process then incurs cold misses when it accesses its pages. Address-space identifiers (ASIDs) tag entries so multiple processes can retain mappings, provided hardware uses the current ASID correctly. Shared code mappings can point to the same physical frame even when processes use different VPNs.

This creates some context-switch cost, but do not assume every process switch clears every cache and TLB. Modern mechanisms are more complex than the simple “everything is cold after a switch” model.

For example, with 4 KiB pages, P1 uses ASID 1 and VPN 10→PFN 100; P2 uses ASID 2 and VPN 10→PFN 170. The same virtual address `10 × 4096+20=40980` translates to 409620 and 696340 respectively. Matching VPN 10 alone cannot select the right entry; lookup must identify the correct address space or old entries must be cleared before switching.

ASIDs have finite width and need not equal PIDs. **Transfer question:** ASID 1 is reused for P3, whose VPN 10→PFN 200. Is retaining `(ASID 1, VPN 10)→PFN 100` safe? **No:** hardware could use P1's old mapping for P3. Before reusing an identifier, the OS must ensure obsolete entries cannot be selected, for example through architecture-appropriate invalidation. ASIDs avoid unnecessary flushes; they do not remove the need to maintain consistent translations.

When two CPUs may both hold translations from one address space, invalidation must cover both before the old frame can be reused. See [TLB Shootdowns and Address-Space Switching](/en/notes/operating-system/tlb-shootdown-and-address-space-switch/) for a step-by-step trace.

## TLBs and real memory costs

Access performance depends on both data caches and address translation. An access can hit the TLB but miss the data cache, or miss the TLB while the page is still in RAM. Profiling tools may expose TLB, cache, and page-fault counters, but interpret their names using the processor documentation.

If a program is slow, do not infer “not enough RAM” from one metric. Consider resident set size, page faults, cache/TLB misses, CPU utilization, and access patterns before changing page sizes or data structures.

### Why can the TLB and L1 look up an address at the same time?

If the CPU waited for the TLB to finish translating an address before starting the L1 lookup, the two delays would occur in sequence. A common L1 design model is **virtually indexed, physically tagged (VIPT)**: the virtual address selects a cache set, and the cache reads candidate tags/data while the TLB translates the address; when the PFN arrives, the cache compares the physical tag to confirm the data line. The two operations begin nearly together, but the result is usable only if translation and access permissions are valid.

```text
Virtual address: [ VPN | page offset ] ─────► select set ──► read candidate tag + data
                       │                                                   │
                       └──► TLB ──► PFN ─────────────────────► compare physical tag
                                                                      │
                                                 tag matches + permission ──► use data
```

The key is that page-offset bits do not change during translation; the VPN is replaced by the PFN. A simple way to prevent two virtual addresses for the same frame from selecting different sets is to keep every set-index bit within the page offset. For a conventional set-associative cache, this condition is equivalent to **cache capacity / number of ways ≤ page size**. This is a basic design rule; an architecture may use different page sizes or have its own alias-handling mechanisms.

For example, with 4 KiB pages and a 32 KiB, 8-way L1, each way spans 4 KiB, so the set can be selected using only page-offset bits. A 64 KiB, 4-way cache has 16 KiB per way; selecting a set then requires a bit from the VPN. If two different VPNs map to the same physical frame, those aliases may select different sets. The cache needs an additional rule—such as restricting how the OS places pages, detecting and invalidating aliases, or using an appropriate hardware mechanism—to avoid retaining copies that can disagree.

Different virtual addresses that refer to the same physical address are called **synonyms**. A **homonym**, by contrast, is the same virtual address used in two address spaces but translated to different physical addresses. A VIPT physical tag distinguishes the two frames in the homonym case; it does not by itself prevent synonyms from selecting different sets. When a page mapping changes, a write-back cache must also follow the architecture's coherence rules so old data cannot be written to a newly assigned frame. The exact handling depends on the CPU and operating system; this diagram explains the principle, not a claim that every current machine uses the same policy. [Adam Wiggins's survey on cache, translation, and protection, §§2.3.2 and 3.1](https://cgi.cse.unsw.edu.au/~cs9242/papers/Wiggins_03:tr.pdf) analyzes index/tag choices and alias-handling approaches.

## Exercise: observe the TLB working set

Allocate a large region, touch one element per page, then repeat long enough for measurements to stabilize. Increase the number of pages and graph average time against working-set size. A rise in cost may suggest pressure on a TLB level, but does not directly reveal its exact entry count.

Initialize the region before measuring to reduce demand-zero/page-fault noise. Ensure the compiler cannot remove the loop; pin the thread to one CPU if comparing one TLB; repeat runs and record variation. Caches, prefetching, page size, frequency scaling, and multiple TLB levels all affect results. The benchmark illustrates a trend; it does not replace CPU documentation or performance counters.

## Summary

- The TLB caches address translations and avoids repeated page-table walks.
- A TLB miss differs from a page fault: one is a missing cache entry, the other concerns page state or permissions.
- Page locality affects TLB hit rate.
- Context switches require address-space distinction but do not always flush all state.
- Data caches and the TLB are separate; measure the right event.

## Check your understanding

**Does a TLB miss mean the page was evicted from RAM?** No. The translation may simply be absent from the TLB.

**Does a TLB hit guarantee data is in L1 cache?** No. The TLB caches mappings; data caches hold memory contents.

**Will larger pages always make a program faster?** No. They can reduce TLB pressure but increase waste and affect allocation.

## Sources checked

[OSTEP, chapter 19](https://pages.cs.wisc.edu/~remzi/OSTEP/vm-tlbs.pdf), supplied PDF pages 209–220, chapter-local pages 1–12. Numerical examples added here are teaching models for reasoning, not executed programs or hardware measurements.

## Read next

After address translation, see what happens when a valid page is not resident: [Demand paging and page faults](/en/notes/operating-system/demand-paging-page-faults/).
