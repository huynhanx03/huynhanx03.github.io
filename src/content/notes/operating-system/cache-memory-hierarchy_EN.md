---
title: "Caches and the memory system: keeping data close to the CPU"
category: "Operating System"
tags: ["cache", "memory hierarchy", "locality", "computer architecture"]
description: "Learn why memory has multiple levels and how programs benefit from locality."
updated: 2026-10-29
translationKey: "operating-system/cache-memory-hierarchy"
---

A CPU can calculate much faster than RAM can provide data. If every addition had to wait for RAM, many execution units would be idle. Computers address this gap with a hierarchy: small, fast storage near the CPU and larger, slower storage farther away.

```text
Registers → L1 cache → L2 cache → L3 cache → RAM → SSD/HDD
fast, small                                      larger, more durable
```

This conceptual diagram does not mean every CPU has these exact levels or configuration. SSD/HDD is not a RAM cache in the same physical sense; the diagram highlights tradeoffs in capacity, latency, and cost.

## Why caches commonly use SRAM while main memory uses DRAM

SRAM and DRAM are both volatile: their contents are not retained after power is removed. They differ in how a bit is stored. A typical SRAM cell uses a latch made from several transistors; a six-transistor cell is a common example. A typical DRAM cell uses one access transistor and a capacitor whose charge represents the bit.

| Characteristic | SRAM | DRAM |
| --- | --- | --- |
| How a bit is stored | A latch holds the state; a six-transistor cell is a common design | A capacitor stores charge, with one transistor used to access the cell |
| While powered | Does not need DRAM-style refresh cycles | Charge gradually leaks, so the system refreshes it periodically |
| Common tradeoff | Fast, but higher area and cost per bit | Higher density and lower cost per bit, but requires refresh |

These are broad tendencies, not latency guarantees for every chip. Actual access time also depends on the design, memory organization, and data path.

This tradeoff helps explain why CPUs commonly use SRAM for small, nearby caches while main memory commonly uses DRAM to provide substantial capacity at a practical cost. It is not a mandatory rule for every system. Capacity and access-time figures in the book's historical table describe computers from its publication period, not current CPU configurations.

## A cache keeps a copy for faster access

A cache keeps a copy of some data from a farther level. When the CPU requests an address:

- **Cache hit:** data is present in the level being checked.
- **Cache miss:** the system must search a lower level or RAM, which usually takes longer.

A cache does not hold all of RAM. It keeps a selected subset and replaces entries when space is needed. Hardware commonly transfers data in **cache lines**, contiguous blocks whose size depends on the CPU. Reading one byte can therefore fetch nearby bytes too.

L1, L2, and L3 often differ in capacity, latency, sharing among cores, and organization. Do not assume one size or latency applies to every machine; check CPU documentation or measure the target system.

### A cache miss is not the same as a page fault

The two events check different state. A cache miss asks whether a **cache line** is present in the cache level being queried. A page fault means the CPU cannot complete a virtual-address access yet; the kernel must check the mapping, permissions, and residency state to decide whether to handle it or report an error.

| Event | Who handles the next step? | Typical path |
| --- | --- | --- |
| Cache miss | Cache hardware and the memory hierarchy | Look in a lower level; if the page is resident in RAM, fetch the line and continue the instruction |
| Page fault | The kernel after the CPU traps | Check the region/permissions; zero-fill, map a page from the page cache, read from a file or swap, resolve copy-on-write, or report an invalid access |

Therefore, a cache miss on a resident page does not need to enter the kernel. Conversely, a page fault does not always read an SSD/HDD: the page may be zero-filled, already available in the page cache, or need a copy-on-write split. Storage I/O is needed only when the suitable backing data is on a storage device. The book's “page file below RAM” picture helps visualize where data may be recovered, but it is not a cache level that the CPU automatically checks like L1/L2. Depending on the mapping, the OS may use swap, reread a file, or create a new page; swap is not required on every machine.

See [Demand paging and page faults](/en/notes/operating-system/demand-paging-page-faults/) for the path through the kernel, backing storage, and instruction retry.

### Must a line exist in both a nearby and a farther cache?

Cache levels do not always hold nested data sets like the book's illustration. **Inclusive**, **exclusive**, and **non-inclusive** describe the data relationship between a pair of levels or between private core caches and a shared cache.

| Policy | Relationship between levels | Consequence to remember |
| --- | --- | --- |
| Inclusive | Every line present in the nearer level also has a copy in the lower level. For example, L1 is a subset of L2. | A line occupies space in both levels. If the lower level evicts its copy, the design must invalidate the nearer copy to preserve inclusion. |
| Exclusive | For the specified pair of levels, an address is in one level or the other, not both at once. | The pair avoids duplicate copies; how lines move on a miss or eviction depends on the implementation. |
| Non-inclusive | The lower level does not promise to contain every line held in nearer levels. The label alone does not mean duplicates are forbidden. | A line missing from the LLC may still be in L1/L2; the system may need other metadata or a snoop filter to locate it. |

So “L1 is a subset of L2” describes an inclusive cache, not a rule for every CPU. AMD's Cortex-A9 documentation describes an option for exclusive L1 data and L2 caches; an Intel document describes a non-inclusive LLC and explains that locating lines absent from the LLC requires another tracking mechanism. Policies can also differ between L1/L2 and the LLC in one processor, so check the documentation for the specific model instead of mechanically adding cache capacities.

## Locality helps the cache predict useful data

Caches work well because many programs exhibit locality:

- **Temporal locality:** recently used data is likely to be used again soon.
- **Spatial locality:** data near a recently used address is likely to be accessed next.

A loop over an array in order often uses both: the next element is nearby, and a region may be revisited. Traversing scattered nodes in a linked structure may have worse locality even when it visits the same number of elements.

Locality is a tendency, not a guarantee. A workload may exceed cache capacity, access randomly, or use data only once. In those cases the hit rate and benefit may be low.

The two kinds describe different behavior. Repeatedly reading the same address has temporal locality without establishing that neighboring bytes will be used. Conversely, streaming through a file once has spatial locality with little data reuse. Do not assume either property automatically implies the other when analyzing a program.

## Where a cache line can go: flexibility versus lookup cost

When a block arrives from RAM, the cache needs a rule for where it can be stored. **Direct-mapped** gives each block one location: lookup is fast, but two blocks mapping to the same line evict one another even when other cache space is free. **Fully associative** permits any line, reducing such conflicts but requiring a broader tag search. **N-way set-associative** divides the cache into sets; a block maps to one set but can occupy one of N ways. More associativity reduces some conflict misses but adds comparison/selection logic and may increase latency/complexity. Real designs balance capacity, latency, energy, and workload.

### The number of sets changes which blocks compete

Suppose a cache has 12 lines and four ways per set. It therefore has `12/4=3` sets. In a simple modulo model, block `b` can go only to set `b % 3`; blocks 0, 3, 6, and 9 all compete for the four ways in set 0. If block 12 arrives next, it also maps to set 0 and must replace one of those four blocks, even though sets 1 and 2 are empty. Total capacity alone does not determine what can stay in the cache; the address-to-set mapping also determines which blocks compete.

This example also shows why an address index is not always a bit slice. When the set count is a power of two, `block % number_of_sets` is equivalent to taking the low bits of the block number. With three sets, this model needs a remainder operation. A real CPU may use its own indexing or hash function, so modulo here is a teaching model for following conflicts, not a description of a specific processor.

### Follow an address through its offset, set, and tag

Suppose an illustrative cache holds **256 data bytes**, uses 16-byte lines, and has two ways per set. Ignoring metadata capacity, it contains `256/16=16` lines and `16/2=8` sets. For byte-addressed physical memory and a simple modulo mapping:

```text
block = address / 16        // Integer division: the block containing the byte.
offset = address % 16       // Byte position inside the line.
set = block % 8             // The only set permitted to hold the block.
tag = block / 8             // Distinguishes blocks sharing that set.
```

Address `0x134`, or 308, yields `block=19`, `offset=4`, `set=3`, and `tag=2`. In an assumed 16-bit address, there are four offset bits, three set bits, and nine tag bits: `[tag | set | offset]`. The cache checks both ways in set 3; a way hits only when its **valid bit is set and its tag equals 2**. Matching the set alone is insufficient because many blocks map there.

Start with an empty cache and read `0x134, 0x1B4, 0x134, 0x234, 0x1B4`. Their blocks are 19, 27, 19, 35, and 27; all three distinct blocks map to set 3. Assuming exact LRU for this example:

| Read | Block/tag | Result | Set 3 afterward, oldest to newest |
| --- | --- | --- | --- |
| `0x134` | 19/2 | Miss, load block 19 | 19 |
| `0x1B4` | 27/3 | Miss, use the empty way | 19, 27 |
| `0x134` | 19/2 | Hit, mark 19 recently used | 27, 19 |
| `0x234` | 35/4 | Miss, replace block 27 | 19, 35 |
| `0x1B4` | 27/3 | Miss, replace block 19 | 35, 27 |

Other sets still have free space, but block 27 cannot move there. This is a conflict miss. More capacity, more associativity, or a different data layout can change the result; follow the mapping rather than merely counting unused cache bytes. Real CPUs may use more complex indexing and approximate replacement. These numbers describe a teaching model, not a particular processor.

## Working sets, streaming, and cache pollution

A **working set** is the code/data a program uses repeatedly during a period. If it fits in a cache level, temporal locality can create many hits. Streaming data may have good spatial locality but little temporal reuse; loading it all can evict code or data that would be reused (**cache pollution**). Some architectures separate L1 instruction and data caches partly because their access patterns differ. Streaming/non-temporal policies depend on CPU and are not always helpful; measure the workload.

## When a cache is full: which line should be replaced?

On a miss, if the target set is full, the cache must evict an old line. Replacement policies try to exploit temporal locality: a recently used line may be needed again soon. Ideally, it would discard the line needed farthest in the future, but the future is unknown. **LRU** (least recently used) uses recent history as a signal; exact LRU can require costly hardware, so systems often use approximations such as pseudo-LRU. FIFO or random selection is simpler and may suit some designs. Pseudo-LRU metadata records clues about access recency; it is not a **dirty bit**. In a write-back cache, the dirty bit says whether a line may differ from the lower level, not how recently the line was used.

Replacement chooses among ways in the address's mapped set, not necessarily any line in the whole cache. Associativity and replacement policy therefore both affect conflict misses. No policy wins for every workload.

### LRU uses the past to guess; it cannot see the future

Assume an empty two-way cache, with blocks `A`, `B`, and `C` all mapping to the same set. Under the access sequence `A, B, C, A`, LRU behaves as follows:

| Access | Result | Cache after access |
| --- | --- | --- |
| `A` | Miss | `A` |
| `B` | Miss | `A, B` |
| `C` | Miss; evict `A` because it was used less recently than `B` | `C, B` |
| `A` | Miss; `A` must be fetched again | `C, A` |

LRU has four misses for four accesses. A hypothetical policy that knows the rest of the sequence would evict `B` when loading `C`, because `B` is never used again while `A` is needed next; the final access to `A` would hit, for three misses total. This policy is often called **MIN/OPT**: it is an offline comparison, not an ordinary implementable heuristic, because it needs to know the future. The example does not prove that LRU is always worse; it shows that LRU guesses from history and is not optimal for every trace.

## Cache-line size is a tradeoff

Large lines exploit spatial locality when a program soon uses nearby bytes. But at fixed cache capacity they reduce the number of lines held, may fetch unneeded data, and consume more bandwidth per miss. Smaller lines retain a working set at finer granularity but may miss some sequential-access benefits. Architecture chooses the actual size; applications rarely change it directly.

## Writing data: write-through and write-back

A cache must also decide what happens when the CPU changes data. With **write-through**, each write is sent immediately to the lower level; lower levels see updates sooner, but every write adds traffic. With **write-back**, the cache updates its copy first and delays writing to the lower level, typically until eviction or a writeback request. This can reduce repeated write traffic, but the cache tracks dirty lines and must coordinate writeback correctly.

### Trace two stores to the same line

Consider a simple model with one L1 cache and RAM below it. Initially `x = 0`, and the line is in L1 and agrees with RAM. Assume the same core stores `x = 1` and then `x = 2`, no other core accesses it, and the line is not evicted in between:

| Time | Write-through | Write-back |
| --- | --- | --- |
| After store `x = 1` | L1 and the lower level both contain `1`; the line is clean in this model. | L1 contains `1`, RAM still has `0`; the line is dirty. |
| After store `x = 2` | L1 and the lower level both contain `2`. | L1 contains `2`, RAM still has `0`; dirty remains one state bit, not a count of stores. |
| When the dirty line is evicted | L1 does not need to write back stale data in this model. | The current line is written to the lower level; `x` becomes `2`. |

Write-back can combine multiple stores into one later writeback in this model. The table tracks logical copies; it does not count exact physical transactions. Store buffers, write size, multiple cache levels, and device protocols can change actual traffic. The example stays within one L1 and RAM so the book's simple policy model is not presented as the behavior of every CPU.

On a multicore machine, each core commonly has nearby private caches and may share a larger cache level. When one core writes a cache line another core holds, the coherence protocol coordinates ownership and consistency among those copies. **Write-back also does not mean data is durable on an SSD/HDD**: CPU caching and power-loss durability are different problems.

Another choice is **what happens when a store misses**. Write-allocate fetches or allocates a line and updates it; no-write-allocate sends the write to the lower level without bringing the line into this cache. If the program will soon read the data it just wrote, write-allocate may help that later read hit. If it writes a stream it will not reuse, fetching a line may occupy cache without helping. A store miss and write-through/write-back are separate questions: one decides whether the line enters the cache, while the other decides when modified data moves to the lower level. Their combination depends on the cache level and design. For write-back, **dirty** means the cached copy has been modified relative to the lower level; it does not mean the line has gone unused for a long time. Recency guides replacement, while dirty state determines whether data needs writing back.

## Several causes of cache misses

An introductory classification is:

1. **Compulsory miss:** first access to a cache line.
2. **Capacity miss:** the working set exceeds the cache's useful capacity.
3. **Conflict miss:** addresses compete for the same line/set under the mapping policy.

This is a reasoning framework, not a perfect diagnosis for every CPU. Prefetchers, multiple cache levels, core sharing, and replacement policy add complexity.

### A cache hit does not mean a dependent instruction can run immediately

A load can find its data in L1, yet a dependent instruction still has to wait for the value to reach its execution unit. This is **load-to-use latency**, which differs from cache-miss service time. If the next instruction depends on the load result, the CPU cannot execute it yet; independent instructions may continue while it waits. That is why pointer chasing often exposes latency more clearly than calculations with many independent values.

To inspect the machine in use, `lscpu --cache` reports cache capacity, type, and sharing as recognized by the OS. Exact values depend on the CPU, so use the target machine's information when analyzing performance.

## A high hit rate can still leave a large cost

Consider a serial model with no overlapping requests: each L1 lookup takes 1 ns; a miss requires **another** 60 ns to finish fetching the data. For 100 reads with 95 hits and five misses, total time is `100×1 + 5×60 = 400 ns`, or 4 ns per read. The 60 ns is defined as additional time after lookup, so do not count lookup again in the miss penalty.

Under these assumptions, `AMAT = hit time + miss rate × miss penalty`. Suppose another design reduces the miss rate from 5% to 2% while increasing lookup from 1 to 2 ns. Its average is `2 + 0.02×60 = 3.2 ns`: fewer misses compensate for slower lookup here. If the penalty were only 5 ns, the first design would take `1.25 ns` and the second `2.1 ns`; the preference reverses.

This is an expected-value calculation within the stated model, not a benchmark. Out-of-order CPUs may overlap misses, some loads sit on more critical dependency paths, and bandwidth contention can change penalties. AMAT exposes the balance between hit time, miss rate, and penalty; it does not replace measuring application runtime.

## Example: traversing a matrix

In a language that lays out a two-dimensional array by rows, walking each row accesses consecutive addresses:

```c
for (int row = 0; row < n; row++)
  for (int col = 0; col < n; col++)
    total += matrix[row][col];
```

Reversing the loop order can make successive reads jump over a large region, using fewer useful bytes per cache line. The result depends on layout, matrix size, compiler, and machine. Benchmark the actual program; do not turn one example into a rule for every language or structure.

## Caches and multiple cores

If several cores have copies of one cache line, a write by one core may require other copies to be updated or invalidated to preserve coherence. Coherence protocols let cores follow consistent rules, but communication has a cost.

Two independent variables on the same cache line can make cores repeatedly compete for the line—**false sharing**. The program can be logically correct but slow due to data layout. This is an advanced optimization problem; first measure and distinguish it from contention on the same variable.

## A cache is not durability

CPU caches primarily make access faster; they are not a durable copy on disk. Data in a cache may not yet have reached RAM or a device. The OS and hardware have separate mechanisms for write ordering and persistence. This distinction returns in filesystem and crash-consistency topics.

## Summary

- A memory hierarchy balances speed, capacity, and cost.
- SRAM usually trades per-bit area and cost for speed; DRAM trades density for the need to refresh.
- Inclusive, exclusive, and non-inclusive policies determine whether cache levels keep duplicate copies.
- A cache miss means a cache line was absent from the level being checked; a page fault needs the kernel to resolve a virtual-address mapping.
- A cache keeps copies to reduce trips to slower levels.
- Temporal and spatial locality explain why some access patterns have better hit rates.
- Misses, random access, and core contention can make a program wait.
- A CPU cache does not guarantee data is durable on storage.

## Check your understanding

**A page is resident in RAM, but the requested line is absent from L1. Must this cause a page fault?** No. It may be only a cache miss; hardware looks in lower levels, fetches the line, and continues. A page fault occurs only if the access also requires the kernel to handle mapping, residency, or permissions.

**If SRAM is faster, why not use it for all RAM?** Each SRAM bit usually needs more transistors and silicon area, so building a large-capacity memory from SRAM would raise chip area and cost. DRAM's denser cells suit large main-memory capacities; the system accepts refresh and different access-time constraints to get that capacity. Both types still lose their contents when power is removed.

**If an address is in L1, can we infer that it is also in the LLC?** Only when the policy for that specific pair of levels guarantees it. With an inclusive policy, the lower level must hold a copy; with an exclusive policy, the pair does not hold the same copy in both levels; with a non-inclusive policy, the LLC may lack the line while L1/L2 still hold it. Thus, “not in the LLC” does not prove that private caches lack the data.

**Does a cache hit mean data came from RAM faster?** No. It means the data was found in that cache level.

**Is sequential array traversal always faster than every other traversal?** Not without knowing layout, workload, and platform; locality is a reason to measure.

**Does cache coherence mean cross-core access has no cost?** No. It maintains consistency rules but can require communication and contention.

**A write-back cache stores `x=1`, then `x=2`; which value reaches the lower level if the line is later evicted? Does write-allocate answer this question?** The current value `x=2` reaches the lower level when the dirty line is written back; the two earlier stores can be combined in this model. Write-allocate does not determine the writeback time. It only says whether a store miss fills a line into the cache or bypasses it.

**A cache has 12 lines and four ways; we read blocks 2, 5, 8, 11, then 14. Why can the fifth block evict a line while eight lines in other sets are free?** All five satisfy `block % 3 = 2`, so only set 2 can hold them. Its four ways are full; block 14 must replace one according to the replacement policy. Ways in sets 0 and 1 cannot hold this block.

**In the set-3 example, what happens if only blocks 19 and 27 alternate after their initial loads? What if the cache becomes direct-mapped with the same 256-byte capacity?** With two ways and no other accesses, both remain present and subsequent reads hit. A direct-mapped cache has 16 sets: `19 mod 16=3` and `27 mod 16=11`, so this pair also coexists. More associativity does not automatically improve every address pair; at fixed capacity, the set count changes too. Blocks 19 and 35 would conflict in the direct-mapped version because both map to set 3.

**A load hits in L1, but the next instruction uses its result. Why might the CPU still wait?** The value needs time to reach the execution unit. Independent instructions may run meanwhile, but the dependent instruction cannot start yet.

## Read next

Caches are part of the memory system. Explore address spaces, paging, and virtual memory in [Computer Architecture & Memory](/en/notes/topics/computer-architecture-and-memory/).

Sources: *Inside the Machine*, Chapter 11, printed pp. 215–233 (PDF pp. 237–255); [Intel Technology Journal, Volume 17, Issue 1](https://www.intel.com/content/dam/www/public/us/en/documents/research/2013-vol17-iss-1-intel-technology-journal.pdf), PDF pp. 12–15, on SRAM/DRAM cells and memory-system tradeoffs; [AMD Zynq 7000 Technical Reference Manual: exclusive L1/L2 configuration](https://docs.amd.com/r/en-US/ug585-zynq-7000-SoC-TRM/Exclusive-L2-L1-Cache-Configuration); [Intel Xeon Scalable: LLC hierarchy changes](https://www.intel.com/content/www/us/en/developer/articles/technical/xeon-processor-scalable-family-technical-overview.html); [Cornell CS 3410: Caches](https://courses.cs.cornell.edu/cs3410/2026sp/notes/caches.html) on cache organization and write policies; the [MIT 6.004 cache worksheet](https://ocw.mit.edu/courses/6-004-computation-structures-spring-2017/e3780374f88b6201126fccda717635f7_caches_worksheet.pdf) on address decomposition and AMAT. For cache inspection, see [`lscpu`](https://man7.org/linux/man-pages/man1/lscpu.1.html).
