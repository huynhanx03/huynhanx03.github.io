---
title: "Paging and page tables: mapping memory in pages"
category: "Operating System"
tags: ["memory", "paging", "page table"]
description: "Follow how an address splits into a page number and offset, then maps a virtual page to a physical frame."
updated: 2026-10-28
translationKey: "operating-system/paging-page-tables"
---

Mapping every virtual byte to a physical byte would require an enormous table. Paging divides an address space into fixed-size blocks called **pages**; physical RAM is divided into same-sized **frames**. A page table maps virtual pages to physical frames.

Pages and frames have equal size but are different concepts: a page belongs to a virtual address space, while a frame is a location in RAM. Page sizes depend on architecture and OS support; do not assume there is only one size.

## Splitting an address into page number and offset

Suppose, for illustration, that a page is 4 KiB = 4096 bytes. The offset requires 12 bits because `2^12 = 4096`. A virtual address can be viewed as:

```text
virtual address = virtual page number | offset
```

The MMU looks up the virtual page number in the page table to find a frame. The offset stays unchanged because the position within the page is preserved:

```text
page table[virtual page number] = physical frame number
physical address = (physical frame number << offset_bits) | offset
```

For example, if a virtual page maps to physical frame 20 and the offset is 37, the requested byte is at offset 37 within frame 20. This illustrates the arithmetic; real addresses depend on CPU width and paging mode.

### A small address space scattered through RAM

OSTEP Figures 18.1–18.2 use a 64-byte address space, 16-byte pages, and 128 bytes of RAM: four virtual pages and eight physical frames. The process's pages need not be adjacent:

| Virtual page | Physical frame | Physical address range |
| ---: | ---: | ---: |
| 0 | 3 | 48–63 |
| 1 | 7 | 112–127 |
| 2 | 5 | 80–95 |
| 3 | 2 | 32–47 |

Frame 0 is reserved for the OS, while frames 1, 4, and 6 are free. The page table records these VP-to-PFN pairs. Consecutive virtual addresses can therefore land in distant frames; virtual page 1 does not mean physical frame 1.

In the same model, virtual address `21 = 010101₂` splits into VPN `01₂ = 1` and offset `0101₂ = 5`. VPN 1 maps to PFN 7, so the physical address is `7 × 16 + 5 = 117`. The offset stays the same; only the VPN is replaced by the PFN.

## What does a page-table entry contain?

A **page-table entry (PTE)** usually contains a frame number and control bits. When reading a PTE, keep three questions separate: does this virtual address belong to a valid mapping for the process; is the page currently resident in RAM; and is the requested operation allowed? A PTE or related structure may record these states, but the encoding depends on the architecture and OS.

The kernel creates and changes page tables; hardware uses them during execution. OSTEP's conceptual model calls a page outside the address space **invalid**; access faults and the OS usually rejects it. A valid page that is not resident may be in swap or need to be loaded/zero-filled; the OS can handle that fault and retry the instruction. A resident mapping that forbids the operation instead causes a protection fault.

This distinction matters when reading Figure 18.5: it is a sample 32-bit x86 PTE, where bit `P` says whether a page is **present** in RAM; it is not the same as the broader idea “is this virtual address mapped?”. On Linux, a page that is not present but is in swap still has metadata for locating the swap file and offset; an unmapped page is different.

The x86 PTE in the figure also illustrates a PFN, read/write and user/supervisor permissions, PWT/PCD/PAT bits related to memory/cache behavior, accessed/dirty state, and a global bit. Read these as categories of information, not a bit layout shared by every CPU or paging mode. In a flat table, hardware looks up a PTE at `page-table base + VPN × sizeof(PTE)`; the entry supplies a PFN to combine with the offset.

| Page state | Meaning | Typical path |
| --- | --- | --- |
| Address is outside a valid mapping | The process may not use this virtual page | Fault; the OS usually rejects the access |
| Mapping is valid but the page is not resident | For example, the page was swapped out | Page fault; the OS may load it and retry |
| Page is resident but permission is missing | For example, a store to a read-only page | Protection fault; do not perform the forbidden access |
| Page is resident and permission allows the operation | The mapping and access both pass | Combine PFN and offset, then access RAM |

Page tables in RAM also cost time: without translation caching, a data access requires reading a PTE and then reading or writing the data. Instruction fetches also need translation. The TLB caches recent mappings so a PTE need not be read from RAM for every reference.

## The page table is data that must be read too

Continue with the same tiny machine: 6-bit virtual addresses (64 bytes), 16-byte pages, and 128 bytes of RAM (8 frames). To count the steps, assume 4-byte PTEs and a linear table starting at physical address 0 inside OS-reserved frame 0; the PTEs store the mappings in the table above. Consider only a one-byte data load at virtual address 21; ignore instruction fetches, the TLB, and all caches.

`21 = 01|0101` in binary: VPN 1, offset 5. Hardware first reads the PTE at `0 + 1 × 4 = 4`. The entry supplies PFN 7 and permissions; after checking them, hardware forms `(7 << 4) | 5 = 112 + 5 = 117` and reads physical byte 117. Address 4 holds the **mapping**, while address 117 holds the **data**; confusing them breaks the page walk. The 7-bit physical address width differs from the 6-bit virtual width because the number of frames need not equal the pages in one process's address space.

This one virtual reference needs two memory accesses in the uncached model. Executing an instruction also requires fetching it: if counting both an instruction fetch and a data load, each reference needs translation, not one translation for the entire program. A TLB hit can avoid reading the PTE; data caches and page-walk caches further change the number of actual DRAM requests. This access count is therefore not an exact real-machine latency prediction.

### Trace the page table in an array loop

The book uses a different model to expose repeated costs: a 64 KiB virtual address space, 1 KiB pages, 4-byte PTEs, and a linear page table beginning at physical address 1024. Code is on VPN 1, mapped to PFN 4. A 1000-element array of 4-byte integers begins at virtual address 40000; VPNs 39–42 map to PFNs 7–10. This trace teaches how to count references; it is not the address layout of a real executable.

For a store `array[i] = 0`, the virtual address is `40000 + 4i`. The first five iterations stay on VPN 39:

| `i` | Element virtual address | VPN / offset | Physical PTE address | PFN | Physical data address |
| ---: | ---: | --- | ---: | ---: | ---: |
| 0 | 40000 | 39 / 64 | 1180 | 7 | 7232 |
| 1 | 40004 | 39 / 68 | 1180 | 7 | 7236 |
| 2 | 40008 | 39 / 72 | 1180 | 7 | 7240 |
| 3 | 40012 | 39 / 76 | 1180 | 7 | 7244 |
| 4 | 40016 | 39 / 80 | 1180 | 7 | 7248 |

For the first row, `40000 = 39 × 1024 + 64`; VPN 39's PTE is at `1024 + 39 × 4 = 1180`; frame 7 begins at `7 × 1024 = 7168`, so the integer's first byte is at `7168 + 64 = 7232`. In the book's no-TLB/no-cache model, one loop iteration has four instruction fetches (`mov`, `incl`, `cmp`, `jne`) and one data store. Each reference first reads a PTE and then fetches or writes its content: 5 PTE reads + 5 code/data accesses = 10 logical memory accesses per iteration. The first five iterations therefore produce 50 references in the figure, even though they touch only two distinct PTEs: the code PTE at physical address 1028 and the array PTE at 1180. With a TLB, those repeated PTE reads may become TLB hits; caches and page-walk caches also change the number of DRAM accesses.

**Predict when the loop reaches another page:** each page holds `1024 / 4 = 256` integers. Thus `i = 239` is still on VPN 39, while `i = 240` begins VPN 40: the PTE moves to `1024 + 40 × 4 = 1184`, the example maps it to PFN 8, and the physical data address becomes `8 × 1024 + 0 = 8192`. Subsequent elements remain contiguous in virtual addresses even though translation uses another PTE and frame. On real hardware, the TLB can hold multiple mappings, so changing VPN does not guarantee a miss.

**Change the request:** Keep the mapping but make the PTE read-only; the program wants to write byte 21. Should hardware store to physical byte 117 and then report an error? **No:** permission must be checked before permitting the data store. An existing mapping does not grant write permission. With a TLB, permissions cached alongside translations must also be checked on hits; a cached PFN does not remove protection checks.

## Multi-level tables address table size

Wide address spaces make a flat table expensive because it contains entries for every possible page, including unused regions. Many architectures use multi-level page tables: upper levels point to child tables, and only needed branches are created. This saves space for sparse address spaces but makes lookup more complex.

An address may be split into several index fields:

```text
level-1 index | level-2 index | ... | page offset
```

The MMU follows these indices to the final PTE. The number of levels and width of each index depend on the architecture; large pages can reduce the number of entries needed for some workloads.

## Internal fragmentation and physical memory

Paging removes external fragmentation from fixed-size frame allocation: a process does not need contiguous physical frames. But the last page of a region may contain unused bytes, causing internal fragmentation. Page tables also consume RAM, and allocating a page does not mean the program uses every byte in it.

Scattered physical frames can still back a contiguous virtual address range. This lets the kernel and allocators provide convenient memory even when physical RAM is fragmented.

## Page permissions protect code and data

The kernel can mark a region read-only or non-executable. For example, program code usually does not need write permission; under modern protection policies, a stack usually does not need execute permission. Exact permissions depend on platform and configuration.

If a program writes to a read-only page, a protection fault prevents erroneous or unauthorized access. Copy-on-write is a special case: two processes temporarily share a read-only page; when one writes, the kernel creates a private copy and updates its mapping.

## Summary

- Paging maps virtual pages to same-sized physical frames.
- An address splits into page number and offset; translation changes the page number and preserves the offset.
- A PTE contains a frame plus relevant permissions and state.
- Multi-level page tables save space for sparse address spaces.
- Paging removes the need for contiguous physical memory but still costs page-table space and may waste part of a page.

## Check your understanding

**Are a page and a frame the same object?** No. A page is a virtual block; a frame is a physical RAM block.

**Does paging eliminate all memory waste?** No. The last page can be partly unused, and page tables consume space.

**Does the offset change during translation?** No. The MMU finds the frame and preserves the position within the page.

## Sources checked

[OSTEP, chapter 18](https://pages.cs.wisc.edu/~remzi/OSTEP/vm-paging.pdf), supplied PDF pages 195–205, chapter-local pages 1–11; [Intel SDM, Volume 3A, chapter 4](https://cdrdv2-public.intel.com/812386/253668-sdm-vol-3a.pdf) for x86 paging formats; and the [Linux pagemap documentation](https://docs.kernel.org/admin-guide/mm/pagemap.html) for distinguishing unmapped pages from pages in swap. Numerical examples added here are teaching models for reasoning, not executed programs or hardware measurements.

## Read next

Multi-level tables still need fast lookup. [The TLB and address translation](/en/notes/operating-system/tlb-address-translation/) explains the cache for recent mappings.
