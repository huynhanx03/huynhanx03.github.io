---
title: "Relocation and segmentation: dividing memory into regions"
category: "Operating System"
tags: ["memory", "segmentation", "relocation"]
description: "Compare logical addresses, dynamic relocation, and segmentation with paging to understand memory protection."
updated: 2026-10-29
translationKey: "operating-system/segmentation-and-relocation"
---

Before paging became widespread, many systems needed to load a process into one contiguous RAM region. If a program was compiled assuming a fixed starting address, the kernel could not easily place it elsewhere without modifying every address. **Relocation** solves this by translating addresses referenced by the program to the actual load location.

## Base and bounds: simple dynamic relocation

A basic model uses a base register containing the process's physical starting address and a bounds/limit register containing the size of its valid region. Logical address `x` becomes `base + x` if `x` is within the limit; otherwise hardware raises an error.

```text
if 0 <= logical_address < limit:
    physical_address = base + logical_address
else:
    protection_fault
```

This is illustrative. Actual base/limit registers, address units, and checks depend on architecture. The main idea is that hardware can move a process without changing its code and prevent accesses beyond its allocation.

In a simple base-and-bounds system, the bound can represent the valid virtual-space size (check the offset before adding base) or the final physical address (add base and then check); consistent implementations can express the same limit. Base/bounds are CPU state: on a context switch the kernel saves them in process metadata and loads the next process's values before returning to user mode. The kernel also manages free regions to allocate RAM on process creation and reclaim it on exit.

**Static relocation** can modify addresses in an executable when the loader places it in RAM. It does not itself protect one process from another's memory and makes moving a running program harder. **Dynamic relocation** translates each access in hardware. The kernel can place or move an address space while the process is not running, update its saved base, and let the program keep using the same virtual addresses.

## Follow one run from process creation to a fault

Put these steps together as one execution. At boot, the kernel installs handlers for system calls, the timer, invalid memory accesses, and illegal instructions; it also initializes the process table, free-memory list, and timer. When creating A, the kernel allocates metadata and memory, loads its base/bounds, then uses the return-from-trap path to start A in user mode.

| Event | Hardware | Kernel |
| --- | --- | --- |
| A runs normally | For every instruction fetch or load/store, check that the address is within bounds, then add the base and access RAM. | No per-reference intervention is needed for a valid access; A runs directly on the CPU. |
| Timer expires | Save the required state and enter the handler in kernel mode. | The scheduler may save A's context, including base/bounds, load B's context, then request return-from-trap. |
| B resumes | Restore B's state, return to user mode, and continue from its saved PC. | The kernel does not need to rewrite B's addresses. |
| B uses an out-of-bounds address | Raise an exception and enter the installed handler; do not perform the forbidden RAM access. | Handle the fault; in the book's example, terminate B, reclaim its memory, and remove its process entry. |

Timer preemption and a protection exception are different paths for the kernel to regain control. A timer interrupt may lead to resuming the same process; a context switch happens only if the scheduler selects another one. A bounds fault, by contrast, is not a scheduling event: it reports that the current operation is invalid. The exact register-save and exception behavior depends on the architecture.

## Check the boundary before adding the base

Assume a one-CPU model with contiguous allocation, `base=32768`, and `limit=16384` bytes. The limit is a **length**, so valid virtual addresses occupy `[0, 16384)`. There is no paging, TLB, or swap in this model. While A runs, hardware applies the same rule to instruction fetches and loads/stores:

| One-byte reference | Virtual address | Check | Physical result |
| --- | --- | --- | --- |
| Instruction fetch | 128 | 128 < 16384 | 32896 |
| Data read | 15360 | 15360 < 16384 | 48128 |
| Last-byte read | 16383 | 16383 < 16384 | 49151 |
| Read just past the region | 16384 | Equal to limit, outside range | Fault; do not allow a read of 49152 |

Adding the base without checking bounds could let the final reference read another physical region. Letting user mode modify base/limit would likewise allow it to expand its reach into kernel data. Checking every reference and restricting register updates to the kernel are both necessary.

Now stop A, copy its entire 16 KiB region to `base=65536`, and update its saved base before resuming. Virtual pointer 15360 stays unchanged, but the next read reaches `65536+15360=80896`. Relocation costs copying 16 KiB rather than rewriting every pointer. In return, unused space between heap and stack still occupies the allocated region; one bound pair also does not provide separate code/data permissions.

**Transfer question:** Is a 4-byte load starting at 16382 valid? **No:** it needs bytes 16382, 16383, 16384, 16385; the last two are outside the region. The table's one-byte rule must be extended to check the entire access range, using overflow-safe arithmetic. This tests the protection model; consult the specific ISA for exception reporting and behavior of instructions crossing a boundary.

## Segmentation follows program meaning

Base/bounds places an entire address space in one contiguous physical region. But a typical program uses code, heap, and stack in a few separate regions; the large gap between heap and stack still counts toward the allocation. Segmentation generalizes base/bounds: instead of one register pair, hardware has a base/limit pair for each **segment**. The OS can place code, heap, and stack at different physical locations, allocating RAM only for the used parts of each region.

In OSTEP's example, code has base 32 KiB, heap has base 34 KiB, and stack has base 28 KiB; each segment is 2 KiB long. Virtual address 100 is in code, so it translates to `32 KiB + 100 = 32868`. Virtual address 4200 is in a heap that starts at 4096: its offset is `4200 − 4096 = 104`, so its physical address is `34 KiB + 104 = 34920`. Do not add the full virtual address to the heap base; first find the offset relative to the selected segment's start.

## Hardware identifies the segment and checks its offset

Hardware needs to know two things: which segment is referenced and where the byte lies within that segment. An explicit design can reserve high address bits for a selector and use the remaining bits as the offset. With a 14-bit address space and three code/heap/stack segments, two selector bits and twelve offset bits can be used. Two bits select four values, leaving one selector unused; a system could place code with the heap and use one selector bit instead.

After selecting segment `s`, the basic translation is:

```text
segment = decode_segment(virtual_address)
offset  = decode_offset(virtual_address)

if offset is outside segment[s].limit:
    protection_fault
else:
    physical_address = segment[s].base + offset
```

In the 14-bit model, `offset` is at most 4095, and hardware compares it with the selected segment's limit. An offset equal to the limit is already outside the segment. This kind of invalid access is the origin of the term “segmentation fault,” even though a system may use that error name without implementing classic hardware segmentation.

Using the book's bit split, virtual address `4200` is `0x1068`, or `01 | 0000 0110 1000` in 14 bits. The `01` selector chooses the heap; the remaining 12 bits give offset `0x068 = 104`. Because `104 < 2 KiB`, the reference is within bounds; adding the heap base of `34 KiB` gives physical address `34920`. This is the same heap example above, now traced through the selector and offset that the hardware decodes.

Another approach is to infer the segment from how the CPU forms the address: instruction fetches from the program counter use code; addresses based on the stack/base pointer use the stack; other addresses use the heap. This is an architectural choice, not a universal rule for all CPUs.

## The stack can grow in the opposite direction

Code and heap commonly grow toward higher addresses, while the classic stack grows toward lower addresses. The segment register therefore needs to track the growth direction. In the book's stack example, virtual address 15 KiB has selector `11` and a raw offset of 3 KiB. Because the stack grows backward within a 4 KiB region, its relative offset is `3 KiB − 4 KiB = −1 KiB`. The stack base is 28 KiB, so the physical address is `28 KiB − 1 KiB = 27 KiB`. Hardware must also check that the absolute offset is within the allocated stack size.

This is the representation in the book's teaching model. Do not assume every real architecture encodes a stack or calculates its offset this way; exact rules depend on the ISA and segment-management design.

## Protection and code sharing

Base and limit tell hardware whether an address lies in a segment; they do not say whether the requested operation is allowed. Each segment can also have read, write, and execute permissions. If a process writes to read-only code or executes data not marked executable, hardware raises a protection fault for the OS to handle.

Code usually does not change while running, so several processes can map the same physical code region as read/execute. Each process still has its own heap and stack. This saves RAM without allowing one process to modify code used by another. Permissions must be checked for each access type; checking only the offset is not enough.

Figure 16.5 gives the same code address different outcomes depending on the operation: code at base `32 KiB` is readable/executable, while the heap at base `34 KiB` is readable/writable.

| Operation | Bounds | Permission | Result |
| --- | --- | --- | --- |
| Instruction fetch at VA `100` in code | `100 < 2 KiB` | Read/execute | Allowed; PA `32 KiB + 100 = 32868` |
| Write at VA `100` in code | `100 < 2 KiB` | No write permission | Protection fault; do not write RAM |
| Write at VA `4200` in heap | Offset `104 < 2 KiB` | Read/write | Allowed; PA `34 KiB + 104 = 34920` |

Therefore, translating an address and passing the bounds check are not enough: hardware must also check the permission for that operation before accessing RAM.

Coarse-grained segmentation uses a few large regions such as code, heap, and stack. Fine-grained segmentation can create many smaller segments; some historical systems used segment tables, and compilers could split code and data into multiple units. Fine-grained division gives the OS more information about which regions are in use, but needs more tables and metadata. More segments do not remove allocation problems: if every segment still needs one contiguous physical region, variable-sized regions can still leave scattered holes.

## The OS must manage segments and free space

Each process has its own segment registers. During a context switch, the kernel saves the old process's registers and loads the next process's set before letting it run. When creating an address space or adding a segment, the kernel must find a contiguous physical region large enough; when a process exits, that region returns to the free-space list.

External fragmentation occurs when the total free capacity is large enough but split among nonadjacent holes. Figure 16.6 in the book shows 24 KiB free in three separate ranges; a new 20 KiB segment still does not fit into any one range. The problem is not the total amount of free RAM, but the requirement for one contiguous extent.

The OS can try different hole-selection policies:

- **First fit** chooses the first hole large enough.
- **Best fit** chooses the smallest hole that is still large enough.
- **Worst fit** chooses the largest hole.
- **Buddy** is another family of free-space management schemes; see [free-space management](/en/notes/operating-system/free-space-management/) for how blocks are split and coalesced.

These policies try to reduce fragmentation or preserve large holes, but no choice removes the underlying problem for every workload. Compaction can stop processes, move allocated segments to gather free holes into a larger extent, and update base registers. That may let a new request succeed, but copying data costs CPU time and memory bandwidth. The note on [fragmentation, compaction, and huge pages](/en/notes/operating-system/memory-fragmentation-compaction/) explains kernel compaction at physical-page granularity; it has the same broad goal of gathering contiguous space but a different object and mechanism from the book's segment example.

## What segmentation solves—and what it does not

Segmentation avoids allocating RAM for the virtual gap between code, heap, and stack; it also supports region-level permissions and code sharing. But each segment is still one contiguous range. If a heap is one large segment with only a few scattered parts in use, the whole segment must still be allocated and kept under this model. Segmentation therefore does not support a general sparse address space.

Paging addresses the problem at a smaller granularity: it divides virtual memory into fixed-size pages and maps each page to a physical frame, without requiring the entire segment to occupy one contiguous physical range. In exchange, paging needs page tables and has other forms of waste. That is the core difference: segmentation divides variable-sized logical regions; paging divides fixed-size blocks.

## Paging uses fixed-size units

Paging splits addresses into equal-size pages and maps them to noncontiguous physical frames. This removes the need for one contiguous physical region per process, at the cost of page tables and possible waste in a final page. Segmentation defines boundaries by logical regions; paging uses fixed-size units.

In x86-64 long mode, `CS`, `DS`, `ES`, and `SS` have a base of zero, and segment limits are not used to check addresses as they are in the variable-sized segmentation model. `FS` and `GS` can still contribute a base to a linear address; operating systems and ABIs use them for some thread-local or kernel-specific data. Paging handles the ordinary mapping from virtual pages to physical frames and enforces access permissions. The segment diagram above is therefore a model for understanding relocation and region-level protection, not how Linux x86-64 gives each process region a contiguous physical segment. See [Intel SDM, Section 3.4.2.1](https://www.intel.com/content/www/us/en/developer/articles/technical/intel-sdm.html) for segmentation rules in 64-bit mode.

## Fragmentation reflects allocation strategy

- **External fragmentation:** free space is split among allocated regions.
- **Internal fragmentation:** an allocated region exceeds the requested data size, wasting the difference.

Variable-sized regions are prone to external fragmentation; fixed units such as pages avoid that kind of hole at the frame-allocation level but can waste space internally. Allocator design and unit size trade management simplicity, flexibility, and utilization.

## Exercise: check address bounds

Choose a small address space. For each segment, write its base, limit, growth direction, and permissions. Classify a sequence of virtual addresses as valid or protection faults; for valid ones, calculate the physical address under the model. Then change limits, calculate the valid-address fraction, and see whether a pair of segments covers the full address space or leaves invalid gaps.

When comparing with a simulator, fix its seed and record the boundary convention: a limit often means a length, so the address exactly at the upper boundary may be outside the segment. Do not apply a textbook formula to real hardware without checking its ISA.

## OSTEP homework: trace addresses and segment boundaries

The Chapter 16 homework simulator divides an address space of size `A` into two halves: a VA `< A/2` selects segment 0, and a VA `≥ A/2` selects segment 1. Segment 0 grows from the start of the address space: it is valid when `VA < L0` and translates to `PA = B0 + VA`. Segment 1 occupies the end of the address space and grows backward: it is valid when `VA ≥ A − L1`, and translates to `PA = B1 + VA − A`. Thus, for segment 1, `B1` is the upper boundary of its physical region; its bytes occupy `[B1−L1, B1)`. This is the simulator's convention, not a universal segment formula for every CPU.

### 1. Translate addresses for each seed

Run the same configuration with `-s 0`, `-s 1`, and `-s 2`; add `-c` to have the simulator calculate the answers:

```sh
python3 segmentation.py -a 128 -p 512 -b 0 -l 20 -B 512 -L 20 -s 0 -c
```

With this configuration, segment 0 is valid at VAs `0–19` and maps them as `PA=VA`; segment 1 is valid at VAs `108–127` and maps them as `PA=VA+384`. The five addresses for each seed produce:

| Seed | VAs in generated order | Results in the same order |
| --- | --- | --- |
| 0 | `108, 97, 53, 33, 65` | `PA 492, S1 violation, S0 violation, S0 violation, S1 violation` |
| 1 | `17, 108, 97, 32, 63` | `PA 17, PA 492, S1 violation, S0 violation, S0 violation` |
| 2 | `122, 121, 7, 10, 106` | `PA 506, PA 505, PA 7, PA 10, S1 violation` |

For seed 0, VA `108` is the first byte in segment 1: `512 + 108 − 128 = 492`. VA `65` is also in segment 1's half, but it would map to `449`, below the physical boundary `512−20=492`, so it is rejected. A seed reproduces the same address sequence within the same simulator random-number environment; it does not change which addresses are valid.

### 2. Find the valid and invalid addresses nearest each boundary

With `A=128` and `L0=L1=20`, the valid intervals are `[0,20)` and `[108,128)`. Therefore, the highest valid VA in segment 0 is `19`, and the lowest valid VA in segment 1 is `108`. The gap between them is `[20,108)`: the lowest invalid address is `20`, and the highest is `107`. A limit is a length, so VA exactly `20` is already outside segment 0; likewise, segment 1 begins at `128−20=108`.

### 3. Make only the two ends of the address space valid

For a 16-byte address space, each half is 8 bytes. Set `L0=L1=2`: segment 0 keeps VAs `0,1`, while segment 1 keeps the last two VAs, `14,15`. Place the segments at opposite ends of physical memory:

```sh
python3 segmentation.py -a 16 -p 128 -b 0 -l 2 -B 128 -L 2 -A 0,1,2,3,4,5,6,7,8,9,10,11,12,13,14,15 -c
```

The result is `VA 0,1 → PA 0,1`; `VA 2–13` cause segmentation violations; and `VA 14,15 → PA 126,127`. The two physical regions do not overlap, and both fit in the 128-byte physical memory.

### 4. Make roughly 90% of random addresses valid

If the simulator chooses addresses uniformly from `[0,A)`, the probability of a valid address is `(L0+L1)/A`. With `A=128`, `L0=58`, and `L1=57`, that is `115/128 ≈ 89.84%`, close to 90%. For example, place segment 0 at the start of physical memory and segment 1 at its end:

```sh
python3 segmentation.py -a 128 -p 512 -b 0 -l 58 -B 512 -L 57
```

The two limits determine how much of the virtual address space is valid. The bases choose where the physical regions are placed and must keep them in RAM and non-overlapping. `89.84%` is a probability under the uniform-address model, not a promise that every short trace will have that exact fraction; a finite sample can differ.

### 5. Make every address invalid

Set both limits to zero. Each segment then has zero length and contains no valid address:

```sh
python3 segmentation.py -a 128 -p 512 -b 0 -l 0 -B 512 -L 0 -A 0,64,127 -c
```

All three VAs are rejected: `0` selects segment 0, while `64` and `127` select segment 1, but both corresponding limits are zero. A physical base cannot make an empty segment valid.

## Summary

- Relocation lets a program reside at a different physical location without rewriting every address.
- Base/bounds provide a simple translation and range check.
- Segmentation divides logical regions, each with a base, limit, and permissions.
- Variable-sized regions can suffer external fragmentation.
- Paging uses fixed-size pages and noncontiguous frames, avoiding the need for contiguous physical allocation with different costs.

## Check your understanding

**Are segmentation and paging two names for the same mechanism?** No. One uses variable-sized logical regions; the other uses fixed-size blocks.

**Does paging have no fragmentation?** It avoids external fragmentation in fixed-size frame allocation but can still have internal fragmentation and page-table costs.

**Can one base/bounds pair protect code from writes?** Not by itself; permissions or separate regions are also needed. One pair only illustrates relocation and range checking.

## Sources checked

[OSTEP chapter 15 online](https://pages.cs.wisc.edu/~remzi/OSTEP/vm-mechanism.pdf) was checked against the copy in `book-os-network`, supplied PDF pages 152–163, chapter-local pages 1–12; [chapter 16 online](https://pages.cs.wisc.edu/~remzi/OSTEP/vm-segmentation.pdf) was checked against PDF pages 166–174, chapter-local pages 1–9. The web links point to OSTEP 1.10; the 14-bit example, segment sizes, and stack behavior in this note follow the supplied edition. Homework answers were checked against the official [README](https://github.com/remzi-arpacidusseau/ostep-homework/blob/master/vm-segmentation/README.md) and [simulator source](https://github.com/remzi-arpacidusseau/ostep-homework/blob/master/vm-segmentation/segmentation.py). Seeded addresses were calculated from the source's random-number routine and translation rules; the simulator was not run. Other exercises and transfer questions are learning examples and were not run on hardware.

## Read next

See [Paging and page tables](/en/notes/operating-system/paging-page-tables/) to learn how virtual pages map to scattered physical frames.
