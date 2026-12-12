---
title: "Free-space management: fit, split, and coalesce"
category: "Operating System"
tags: ["memory", "allocator", "fragmentation", "free list"]
description: "Compare first fit, best fit, splitting, coalescing, and the effects of alignment on allocators."
updated: 2026-10-29
translationKey: "operating-system/free-space-management"
---

An allocator must find a free region large enough for a request, record the allocation, and reuse it when the caller frees it. The problem appears both in a `malloc` library managing a process heap and in an OS managing physical regions for segmentation. If space is divided into fixed-size blocks, allocation is straightforward: return one item from a list. It becomes harder when requests have different sizes and need one contiguous region.

Suppose 20 bytes are free in two separate holes of 10 bytes each. A 15-byte request still fails: the allocator needs one hole large enough and cannot combine the capacity of two disjoint holes. This is **external fragmentation**. An allocator may also waste space inside a block when it gives out more than requested; that unused difference is **internal fragmentation**.

The chapter's examples assume the heap is one contiguous byte region and a block handed to the caller cannot be moved until the caller invokes `free`. A C program may retain the same address in several variables, on the stack, or in registers; the allocator cannot safely find and update every pointer copy. Therefore a user-space allocator generally cannot compact live blocks. The OS can move a segment when it controls stopping the process and updating its mappings; that is a different setting.

## First fit and best fit

First fit scans from the start of a list and chooses the first sufficiently large block. It is simple but can leave many small fragments near the beginning. Best fit chooses the smallest block that still satisfies the request. This tries to reduce leftover space for one allocation, but requires a deeper search and may create tiny fragments that are hard to reuse.

Worst fit takes the largest free block, intending to leave a large remainder. Despite the intuition, it often scans the entire list and can fragment poorly. Next fit resumes from the previous search position to avoid accumulating small fragments at the front. With first fit, keeping the free list ordered by address can make neighboring blocks easier to find for coalescing.

### Trace one allocation

Suppose the free list contains three blocks in this order: `[10, 30, 20]`. A caller requests 15 bytes. Ignore headers to focus on the policy:

| Policy | Chosen block | Free list after taking 15 bytes | Search |
| --- | ---: | --- | --- |
| First fit | 30 | `[10, 15, 20]` | Stops at the second block |
| Best fit | 20 | `[10, 30, 5]` | Scans the whole list to find the smallest sufficient block |
| Worst fit | 30 | `[10, 15, 20]` | Scans the whole list to find the largest block |

Best fit leaves a 5-byte fragment that may not satisfy later requests. First fit is faster in this trace, but always scanning from the front can accumulate small blocks there. This concrete example does not prove that one policy wins for every allocation/free sequence. List order, coalescing, headers, and request-size distributions all affect the outcome.

Segregated lists keep separate lists for common sizes. A slab allocator, often used in kernels, caches frequently used object types such as inodes or locks. It obtains slabs from a general allocator and returns a slab when its objects are no longer in use. Some slab allocators keep freed objects initialized to avoid repeated setup and teardown costs.

A buddy allocator starts with a region sized to a power of two and recursively splits it until the smallest block that can hold the request is reached. On free, it checks the same-sized buddy; if both are free, they merge, and the process can repeat at the next larger level. This structured address relationship makes coalescing fast and predictable, but power-of-two allocation can waste part of a block through internal fragmentation.

For example, a 64 KiB region is split into 32, then 16, then 8 KiB to hold a 7 KiB request. The caller receives an 8 KiB block, leaving 1 KiB unused inside the allocation. When the block is freed, the allocator merges it with its same-sized buddy only if that buddy is also free. Merging may then continue from 8 to 16, 32, and 64 KiB. The two buddies' addresses differ in a bit determined by the split level, giving the allocator a structured way to find merge partners instead of scanning every free block.

No heuristic is best for every size and lifetime distribution. Linked-list scans can be slow when the list is large; advanced allocators use balanced trees or other structures, trading complexity for faster searches or better scaling on multi-threaded workloads.

## Split and coalesce

If a free block is larger than the request, an allocator can split it into an allocated block and a remainder. When a block is freed, coalescing merges free neighbors into a larger region. Immediate coalescing simplifies later allocation but has metadata and layout costs.

Consider a 30-byte heap in this state: `free 10 | used 10 | free 10`. If the allocator takes 1 byte from the final range, it can return address 20 and leave `free 9` starting at address 21. If the middle range is then freed, the free list can contain three 10-byte nodes even though the whole heap is free. Coalescing recognizes that the three ranges are adjacent by address and merges them into one 30-byte region; merely linking the nodes does not make the memory contiguous again.

The `free(ptr)` API does not receive a size, so the allocator must recover it from metadata associated with the block. One common approach places a header immediately before the memory returned to the program. The header can store size and a check value. When `free` receives the pointer, the allocator steps back to the header, validates metadata, and returns the whole block—including the header—to free space. Thus a request for `N` bytes usually consumes more than `N` bytes.

A free list does not have to live in a separate metadata area. Once a block is free, its own memory can hold links such as `next` and the node size. The allocator therefore does not need to call `malloc` to allocate list nodes while managing the heap. Allocation splits the required region, including its header, from a free chunk; freeing links it back. If adjacent address ranges are only linked rather than merged, the heap can appear to have many small fragments even when total free space is sufficient. Coalescing restores adjacent regions into larger extents.

Real allocators use boundary tags or equivalent metadata to find neighbors; the exact layout varies. Metadata corrupted by an overflow can crash the allocator or create a memory-safety vulnerability.

On Linux with glibc, `malloc(100)` does not have a fixed overhead such as an 8-byte header. The allocator rounds requests for alignment and tracks chunks with allocator metadata; many small requests may come from arenas and be reused after `free`, while a large chunk may be allocated with `mmap`. Unless a tunable fixes it, the `mmap` threshold can adapt to the allocation pattern. Therefore, requested bytes do not directly reveal bytes retained by the allocator or resident RAM. See the [glibc memory-allocation tunables](https://sourceware.org/glibc/manual/latest/html_node/Memory-Allocation-Tunables.html).

## When the heap needs to grow

When its current pool is too small, an allocator requests more virtual address space from the OS and divides that region into blocks. On Linux, `malloc` can use anonymous `mmap` regions; for small blocks, an allocator often serves many requests from arenas it already holds. Physical pages may be supplied only when the program touches them, so a returned address and resident RAM are different things. Calling `free` may return a block only to the allocator for reuse, rather than immediately releasing its mapping.

## Alignment and size classes

Some data types require alignment for correct or efficient CPU access. An allocator rounds size/alignment and stores metadata. Size classes make lookup faster but can leave unused space inside a block (internal fragmentation). Blocks are managed within arenas or pages, so freeing a small object does not necessarily return a page to the kernel.

## Evaluating an allocator

Measure allocation rate, latency percentiles, fragmentation, resident memory, and live object counts on a representative workload. A microbenchmark that repeats one size may measure only the fast path; real workloads have varied sizes and lifetimes.

### Exercise: inspect a free list

Keep the same allocation/free trace and compare first fit, best fit, and worst fit. Record the chosen block, remainder after splitting, and number of list nodes scanned. Then reorder the free list by address and by size. Run a longer trace with coalescing enabled and disabled while varying the fraction of blocks kept live. Observe how a large request can fail even when total free bytes are sufficient if free regions are fragmented. Results depend on the trace and list order; one run cannot prove one policy is universally better.

## OSTEP homework: follow the free list after each request

The questions below use `malloc.py` from OSTEP Chapter 17's homework. Distinguish the **size of a free region** from the pointer returned to the caller: the simulator records allocation sizes in `sizemap`, while `-H` adds a header to the amount removed from the heap. Without `-C`, `free` adds a block to the list but does not merge adjacent blocks.

### 1. Reproduce the default BEST-fit trace

The book's command is:

```sh
python3 malloc.py -n 10 -H 0 -p BEST -s 0 -c
```

Other flags keep their defaults: a 100-byte heap starting at address 1000, no alignment, an address-sorted free list, a 50% allocation probability, a maximum request size of 10 bytes, and no coalescing. Seed 0 generates the ten valid operations below. Each list shows `[address:size]` after the operation:

| Operation | Result | Free list afterward |
| --- | --- | --- |
| `Alloc(3)` | pointer `1000` | `[1003:97]` |
| `Free(ptr[0])` | success (`0`) | `[1000:3], [1003:97]` |
| `Alloc(5)` | pointer `1003` | `[1000:3], [1008:92]` |
| `Free(ptr[1])` | success (`0`) | `[1000:3], [1003:5], [1008:92]` |
| `Alloc(8)` | pointer `1008` | `[1000:3], [1003:5], [1016:84]` |
| `Free(ptr[2])` | success (`0`) | `[1000:3], [1003:5], [1008:8], [1016:84]` |
| `Alloc(8)` | pointer `1008` | `[1000:3], [1003:5], [1016:84]` |
| `Free(ptr[3])` | success (`0`) | `[1000:3], [1003:5], [1008:8], [1016:84]` |
| `Alloc(2)` | pointer `1000` | `[1002:1], [1003:5], [1008:8], [1016:84]` |
| `Alloc(7)` | pointer `1008` | `[1002:1], [1003:5], [1015:1], [1016:84]` |

The allocator splits a block when needed and keeps the remainder in the free list. Without coalescing, adjacent free pieces remain separate nodes: `[1002:1]` and `[1003:5]` occupy neighboring addresses but have not been merged. To predict a trace, update both the blocks held by the caller and the remaining free list after every request. If the generator chooses a free while no pointer is live, the simulator does not count it toward `-n`; it tries again until it produces a valid operation.

### 2–3. Compare BEST, WORST, and FIRST from the same state

Create the state `[1000:20], [1050:15], [1085:15]`, then request 12 bytes. BEST chooses a 15-byte block and leaves 3 bytes; WORST chooses the 20-byte block and leaves 8; FIRST with `ADDRSORT` also chooses the first block, which is 20 bytes. If the two 15-byte blocks tie, BEST picks the one it encounters first. This is one trace, not proof that BEST always causes the least fragmentation.

In the simulator source, FIRST stops as soon as it finds a fitting block, so it may inspect fewer nodes. BEST and WORST scan the entire free list to identify the smallest or largest fitting block; changing list order does not reduce their scan count in this implementation. A production allocator may use different structures and optimizations.

### 4. What does free-list ordering change?

After freeing the blocks above, `ADDRSORT` gives `[1000:20], [1050:15], [1085:15]`; `SIZESORT+` puts the two 15-byte blocks first; and `SIZESORT-` puts the 20-byte block first. With FIRST, the first fitting element determines the allocation location and remainder. BEST/WORST still scan the whole list, but ordering decides which block wins a tie. In this source, those policies count every node through the end of the list.

Use this exact request sequence to observe all three policies:

```sh
python3 malloc.py -S 100 -b 1000 -H 0 -a 1 -l ADDRSORT -p FIRST -A +20,+30,+15,+20,-0,-2,+12 -c
```

Replace `FIRST` with `BEST` and `WORST`; just before `Alloc(12)`, the three holes are `20,15,15`. FIRST/WORST take the 20-byte hole at address 1000; BEST takes the first 15-byte hole at address 1050 and leaves a 3-byte hole.

### 5. Coalescing, large requests, and list size

Coalescing merges only physically adjacent regions. To see the difference, allocate ten 10-byte blocks in a 100-byte heap, free the first three, and request 25 bytes:

```sh
python3 malloc.py -S 100 -b 1000 -H 0 -a 1 -l ADDRSORT -p BEST -A +10,+10,+10,+10,+10,+10,+10,+10,+10,+10,-0,-1,-2,+25 -c
```

Without `-C`, the free list before the final request has three nodes, `[1000:10], [1010:10], [1020:10]`. There are 30 free bytes in total, but no node can satisfy 25 bytes, so the allocation fails. With `-C`, the adjacent nodes merge into `[1000:30]`; the 25-byte allocation succeeds and leaves `[1025:5]`.

For a long random trace such as `-n 1000`, exact results depend on the seed, allocation/free ratio, and request sizes. Without coalescing, small holes and list nodes tend to remain; coalescing can keep adjacent free regions together so larger requests may succeed even though total free bytes did not change. The node count does not decrease monotonically because splitting creates nodes and freeing adds them. In this simulator, `-C` traverses nodes in their current order and merges only when the next node starts exactly where the current one ends; therefore `ADDRSORT` matters. Size-based orderings do not guarantee that every physically adjacent neighbor is merged in this teaching implementation. This is a simulator limitation, not a general requirement for every allocator.

### 6. Increase or decrease the allocation percentage

`-P` is the probability that a generated operation is an allocation. Above 50%, the heap tends to accumulate more live allocations; near 100%, frees are rare, so free capacity gradually runs out and allocation failures become more common. At exactly 100%, nothing is freed. As the value approaches 0, the trace contains more frees and usually holds less live memory, but the result still depends on randomness and request sizes. The simulator requires `-P` to be greater than zero; do not use exactly `-P 0`. If no allocation is live when the generator selects a free, it retries without increasing the completed-operation count.

### 7. Create severe fragmentation with explicit requests

Allocate ten 10-byte blocks, then free every other block with an even index. The free list has five 10-byte holes separated by live blocks: 50 bytes are free in total, but an 11-byte request still fails. `-A` makes this trace repeatable; `-C` cannot merge holes separated by allocated blocks.

```sh
python3 malloc.py -S 100 -b 1000 -H 0 -a 1 -p BEST -l ADDRSORT -C -A +10,+10,+10,+10,+10,+10,+10,+10,+10,+10,-0,-2,-4,-6,-8,+11 -c
```

Change `BEST` to `FIRST` or `WORST`, then change `ADDRSORT` to `SIZESORT+` or `SIZESORT-` to see which node is selected and how ordering breaks ties. Since every hole is only 10 bytes, all three fit policies reject the 11-byte request; changing the policy cannot create a larger contiguous region. When observing `malloc.py`, remember that coalescing with a list not sorted by address is limited by the simulator's traversal logic.

## Summary

- Fit policy chooses which free block to use.
- Splitting uses a larger block; coalescing merges free neighbors.
- Size classes and alignment trade speed against internal fragmentation.
- Freeing an object may not return its page to the kernel.
- Benchmarks should reflect real object sizes and lifetimes.
- Compare allocators with the same trace while varying fit policy, list order, and coalescing.

## Check your understanding

**Does best fit always reduce total fragmentation?** No. Small fragments can accumulate and searching can be expensive.

**Does coalescing merge every free block in the heap?** Only adjacent regions that are compatible under the allocator's rules.

**Does freeing a small object immediately reduce RSS?** Not necessarily.

## Read next

At the kernel level, page tables also need to manage space efficiently for sparse addresses.

## Sources checked

Foundation: OSTEP, Chapter 17, on free lists, fragmentation, and memory allocation. Homework answers were checked against the official [README](https://github.com/remzi-arpacidusseau/ostep-homework/blob/master/vm-freespace/README.md) and [simulator source](https://github.com/remzi-arpacidusseau/ostep-homework/blob/master/vm-freespace/malloc.py); traces were reconstructed from the seed and source logic, not taken from a simulator run during this review. See [`malloc(3)`](https://man7.org/linux/man-pages/man3/malloc.3.html) and [`mmap(2)`](https://man7.org/linux/man-pages/man2/mmap.2.html) to connect the allocator model to Linux interfaces.
