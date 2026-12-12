---
title: "Page-table size and sparse address mappings"
category: "Operating System"
tags: ["memory", "page table", "paging", "address space"]
description: "Calculate flat page-table costs, trace a page walk, and understand multi-level tables for sparse spaces."
updated: 2026-10-29
translationKey: "operating-system/page-table-size-and-multilevel"
---

A flat page table has an entry for every virtual page in the supported address space. With 32-bit addresses and 4 KiB pages, there are `2^32 / 2^12 = 2^20` pages. If each PTE is 4 bytes, one contiguous table needs 4 MiB per process, even if most of its address space is unused.

Under the same assumptions, 100 processes need about 400 MiB just for these tables. This is the book's full linear-table model, not a prediction of Linux or every current operating system's RAM use.

This is an illustrative assumption, not a description of every CPU or OS. With 64-bit addresses, the potential space is much larger, making a flat table even more wasteful.

## Multi-level page tables

Split the virtual page number into fields for different levels. In a two-level example, a page-directory entry (PDE) says whether the corresponding child table exists and which frame contains it; entries in that child table (PTEs) identify virtual-page mappings, frames, and permissions. If a PDE is invalid, there is no child table to walk. If it is valid, the remaining index selects a PTE. A valid PDE therefore says at least one PTE exists in that child table's region; it does not replace each PTE's own valid bit.

Child tables are commonly divided so each piece fits in a physical page. For example, consider a 14-bit address with 64-byte pages: the offset takes 6 bits, leaving an 8-bit VPN. With 4-byte PTEs, a linear table has 256 entries (1 KiB), or 16 page-table pages. Split the VPN into a 4-bit directory index and a 4-bit table index. If only code, heap, and stack near opposite ends are used, the system needs only the child-table pieces containing those mappings plus the directory, rather than all 16 contiguous table pages.

Splitting the table into pages also lets the kernel allocate each piece in a different physical frame. In the book's simple model, a 4 MiB linear table needs one contiguous physical region; as RAM becomes fragmented, finding such a large region can be harder than finding individual pages. The tradeoff is more metadata and a more involved lookup path.

### Read the flat table in the book's 16 KiB example

Figures 20.1–20.2 use a different model: a 16 KiB virtual address space with 1 KiB pages, giving 16 VPNs. Only four entries are valid:

| Region | VPN → PFN | Permission shown | State shown |
| --- | --- | --- | --- |
| Code | `0 → 10` | `r-x` | valid=1, present=1, dirty=0 |
| Heap | `4 → 23` | `rw-` | valid=1, present=1, dirty=1 |
| Stack | `14 → 28`; `15 → 4` | `rw-` | valid=1, present=1, dirty=1 |

The remaining 12 entries have valid=0. The linear table still reserves an entry for all 16 VPNs although only four pages are mapped; this is the empty space a multi-level structure can avoid allocating. The `present` and `dirty` columns reproduce the book's illustrative state, not a promise that every architecture uses the same format or bit-update rules.

Sparse spaces save substantial metadata, and child tables can occupy arbitrary frames, but page walks become more complex. A TLB hit still returns a mapping directly; on a miss, a two-level table reads the PDE and then the PTE, more reads than a linear lookup. Figure 20.6 summarizes the path: a hit checks permissions and combines the PFN with the offset; a miss reads the PDE and then the PTE; an invalid entry faults, insufficient permission raises a protection fault, and a valid mapping is installed in the TLB before retrying the instruction that missed. In the uncached two-level model, that miss path needs two metadata reads before the data access. Hardware page walkers and page-walk caches reduce the cost on architectures that support them. More levels save more space but make a TLB miss more expensive.

## Walk one address through both levels

Continue the 14-bit model with 64-byte pages and 4-byte PDEs/PTEs. Each child table holds `64/4=16` entries and needs 4 index bits; the directory also has 16 entries and fits in one page. Split an address as `directory[4 bits] | table[4 bits] | offset[6 bits]`. Assume the tables and target are in RAM, a TLB miss occurs, the operation is a one-byte read, all relevant permissions allow it, and no huge page is used.

Follow OSTEP Figure 20.5. It gives PDE 0→page-table frame 100 and PDE 15→frame 101; PTE 14 in frame 101 maps to data frame 55. The book does not assign a frame to the page directory, so assume it is in frame 10 (physical base 640) to calculate the PDE byte address. Virtual address `0x3F80` is 16256; its VPN is `16256 // 64 = 254 = 1111 1110₂`, and its offset is 0. The first four VPN bits select PDE 15; the next four select PTE 14:

| Step | Calculation | Meaning |
| --- | --- | --- |
| Read PDE | `640 + 15 × 4 = 700` | PDE 15 is valid and points to page-table PFN 101 |
| Read PTE | `101 × 64 + 14 × 4 = 6520` | PTE 14 in the page table stored in frame 101 |
| Decode PTE | PFN 55 → data base `55 × 64 = 3520` | Virtual page 254 maps to physical frame 55 |
| Read byte | `3520 + 0 = 3520 = 0x0DC0` | Preserve offset 0 |

If PDE 15 is invalid, stop before reading address 6520. If it is valid but PTE 14 is invalid, do not read data address 3520: an existing child table does not make every page it describes valid. A valid TLB hit for VPN 254 can return PFN 55 after checking permissions, skipping both metadata reads. Counting two metadata reads here assumes no caches; it does not claim two DRAM accesses on real hardware.

## Count allocated memory, not just usable PTEs

Figures 20.4–20.5 use a 16 KiB address space with 64-byte pages, or 256 VPNs; six pages are in use: VPNs 0, 1, 4, 5, 254, and 255. The first four share directory index 0, and the last two share index 15, requiring 2 child tables and 1 directory: `3 × 64 = 192 bytes` of metadata. A linear table needs `256 × 4 = 1024 bytes`. Do not count `6 × 4=24 bytes`: once a child table is allocated, its full 64-byte page occupies RAM even if many entries are invalid. Six data pages also cost `6 × 64=384 bytes`, separately from the 192 bytes of metadata.

**Place the same 6 pages differently:** VPNs 0, 16, 32, 48, 64, 80 use 6 different directory indices, requiring 6 child tables + 1 directory = 448 bytes. The space remains sparse but metadata grows although the number of data pages is unchanged. If all 256 VPNs are used, 16 child tables + 1 directory need 1088 bytes, more than the 1024-byte linear table. Multi-level tables save memory by omitting empty branches; they are not smaller in every case.

### When the directory also exceeds a page

With 30-bit addresses, 512-byte pages, and 4-byte entries, the offset is 9 bits and the VPN 21 bits. A table page holds 128 entries, so each index needs 7 bits. With only two levels, the final 7 VPN bits select a PTE but the directory needs 14 index bits: `2^14 × 4=65536 bytes`, exceeding a 512-byte page. Three levels give `7 | 7 | 7 | 9` bits: root, child directory, PTE table, and offset. The task is partitioning VPN bits according to each table page's capacity; address width alone cannot justify assuming every system has two levels.

**Check your reasoning:** Change entry size from 4 to 8 bytes while retaining 512-byte pages and 30-bit addresses. Each page holds 64 entries, allowing at most 6 index bits per level. The VPN remains 21 bits, so four levels are needed if every table must fit in one page: `3 | 6 | 6 | 6 | 9` is one partition. The root uses 8 entries but may still be allocated a whole page. This is a designed teaching structure, not a specific ISA format.

## Larger pages: smaller tables, more internal fragmentation

Keep the same 32-bit address space and 4-byte PTE assumption from the opening example. With 4 KiB pages, the VPN has 20 bits, so a flat table has `2^20 × 4 = 4 MiB` of entries. With 16 KiB pages, the VPN has 18 bits: `2^18 × 4 = 1 MiB`. A fourfold increase in page size reduces the entry count and table size by four. In this model, 100 processes go from 400 MiB to 100 MiB of page tables.

That saving has a cost. A page is an allocation and protection unit; if a process uses only 1 KiB of an allocated 16 KiB page, the remaining 15 KiB cannot be assigned to a separate mapping. This is **internal fragmentation**: unused space inside an allocated unit. Increasing page size therefore does not automatically reduce total RAM use.

A system can support multiple page sizes and use larger pages only for suitable regions. The prominent reason for multiple sizes is to increase the memory range covered by one TLB entry and reduce TLB misses; smaller page-table metadata is another benefit. Managing more sizes also makes virtual memory more complex. In a design with a large mapping at an upper page-table level, one entry can map a larger region; distinguish that from merely grouping several base pages into a larger allocation.

Linux has Transparent Huge Pages (THP) with automatic promotion and demotion. Multi-size THP can allocate groups larger than the base page while retaining individual PTEs; it can reduce page-fault frequency without meaning the whole region is represented by one TLB entry. Policy also depends on kernel configuration, process, and memory range, so do not assume every mapping receives a large page ([Linux: Transparent Hugepage Support](https://docs.kernel.org/admin-guide/mm/transhuge.html), checked 2026-10-29).

## Kernel mappings and shared tables

The kernel can use common mappings in multiple address spaces to make entering kernel mode efficient, with appropriate protection. Different process page tables can point to common library or shared-memory frames; sharing data frames does not require sharing every page-table page. Fork with copy-on-write can share initial pages and copy them on write.

For example, when a process calls `write(fd, p, n)`, the kernel must read data from the virtual address `p` supplied by that process. In a design that keeps the current user mappings installed on kernel entry, this address remains meaningful in the same address-space context; the kernel accesses it at a higher privilege level. That does not make `p` trustworthy: the kernel must still validate and copy user data safely because the pointer may be invalid, unreadable, or changed during handling. User/kernel permissions prevent user code from reading or modifying kernel pages. This is one layout choice, not a required arrangement for every OS.

## Other organizations

### Hybrid segmentation and paging

The book describes a design that combines segmentation with paging. Suppose a 32-bit address uses its top two bits to select a segment: `00` is unused, `01` is code, `10` is heap, and `11` is stack. The remaining address bits before the offset identify a page within that segment. While a process runs, each used segment has a **base/bounds** register pair: `base` points to that segment's page table in RAM; `bounds` limits the number of pages described by the table. On a context switch, the OS must load the new process's pairs.

For example, take an address with `segment=10`, `VPN=5`, and `offset=0x123`. Assume the heap page-table base is `0x8000`, its bound is 8 entries, and each PTE is 4 bytes. Hardware selects the heap's register pair; because `5 < 8`, it calculates the PTE address as `0x8000 + 5 × 4 = 0x8014`. If that entry is valid, permits a read, and maps to PFN 23, the physical address is `23 × 4096 + 0x123 = 0x17123`. If VPN is 8, the bounds check fails before the PTE is read; a free physical frame cannot make an out-of-range address valid.

Each table only needs to describe the address-space portion belonging to its segment, so large gaps between code, heap, and stack need no entries. But the design still depends on segment boundaries; a large, sparse heap can still need entries for holes inside the heap. Variable-sized tables are also harder to place contiguously and can suffer external fragmentation. The hybrid removes gaps between segments but does not solve sparse address spaces as generally as a multi-level table.

**Change one condition:** keep the heap base, bound, and PTEs above, but access `VPN=8`. Can the hardware use a PFN in a PTE to serve it? **No.** The bound limits the pages the segment may describe, and the check occurs before the PTE is read.

An **inverted page table** reverses the organization: one shared table has an entry for every physical frame, recording the process/address space and virtual page using that frame. This reduces metadata tied to the number of virtual pages, but makes reverse lookup harder; systems often need a hash lookup rather than a linear scan. Page tables also need RAM. OSTEP §20.5 describes designs that place tables in kernel virtual memory so parts can be paged out under memory pressure. Accessing such a part needs machinery to restore it and avoid an infinite chain of dependent faults. This does not imply that every current kernel can swap its page tables, or that the entire tree must be loaded before every scheduling event; it depends on the MMU and kernel design.

### Exercise: trace a page walk

For each configuration, calculate offset bits from page size, remaining VPN bits, entries per page-table page (page size divided by PTE size), and the VPN fields assigned to each level. Then trace an address through the directory and child table, checking your result with a page-table simulator if available. Compare one, two, and three levels: what condition permits each walk to continue, how many levels can be skipped when a PDE is invalid, and how many child tables are needed for an address space using code, heap, and stack in only a few regions? A deeper walk makes a TLB miss more expensive; it does not make every access that slow when the TLB hits.

## Summary

- A flat table allocates entries even for sparse address spaces.
- Multi-level tables create child tables only for used regions, at the cost of deeper page walks.
- Larger pages reduce entry count but increase internal fragmentation; TLB coverage and metadata savings are separate benefits.
- Hybrid segmentation/paging omits gaps between segments but not waste inside a segment.
- A PDE points to a page-table portion; a PTE maps one page to a frame and permissions.
- An inverted table saves metadata based on physical frames but needs efficient reverse lookup.
- TLBs and page-walk caches reduce repeated translation cost.
- Huge pages reduce translation pressure but increase granularity and fragmentation.
- Shared mappings still have permissions; sharing does not grant every process write access.
- Computing entries per page and splitting the VPN makes page walks easier to verify.

## Check your understanding

**Does a 64-bit address space make a flat page table cheaper?** No. The number of possible pages is much larger.

**Do huge pages always reduce memory use?** They reduce metadata but can waste data-page space.

**Does a TLB replace the page table?** No. It caches some translation results.

## Sources checked

[OSTEP, chapter 20](https://pages.cs.wisc.edu/~remzi/OSTEP/vm-smalltables.pdf), supplied PDF pages 226–238, chapter-local pages 1–13; Chapter 23 §23.3, PDF page 271, explains protected kernel mappings and handling user-provided pointers. Numerical examples added here are teaching models for reasoning, not executed programs or hardware measurements.

[Linux kernel: Page Tables](https://docs.kernel.org/mm/page_tables.html), checked 2026-10-27, describes folding unused software levels and ending large mappings at upper levels. Actual walk depth therefore depends on architecture/mapping; this article's two-level model is not a universal Linux configuration.

## Read next

Page tables describe mappings, but the kernel must also decide which pages are resident and handle swapping.
