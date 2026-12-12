---
title: "Page replacement: OPT, FIFO, LRU, and Clock"
category: "Operating System"
tags: ["memory", "page replacement", "lru", "paging"]
description: "Simulate a page-reference string to compare fault counts and trade-offs among replacement policies."
updated: 2026-10-29
translationKey: "operating-system/page-replacement-algorithms"
---

Suppose there are three frames and the reference string is `1, 2, 3, 1, 4, 1, 2`. A page fault occurs whenever a page is not resident; when memory is full, the policy chooses a victim. This example shows that an algorithm changes the fault count, but real workloads have more complex locality and page sizes.

RAM can be viewed as a cache of virtual pages. The goal is often to reduce misses/page faults, but a fault that needs storage is usually far more expensive than accessing a resident page. A simplified expected-cost model is `E[T] = P(hit) × T_hit + P(fault) × T_fault`, where `T_hit` and `T_fault` are the **total** service times conditional on each outcome. Because `T_fault` is often large, even a small fault rate can dominate average time. Another formulation separates RAM service from the extra disk cost on a miss: `AMAT = T_mem + P(fault) × T_disk`. Either way, define `T_fault`/`T_disk` consistently; some page faults need no storage access.

With 4 KiB pages, virtual address `0x1234` splits into VPN `1` and offset `0x234`. If VPN 1 is not resident, the CPU raises a page fault; the kernel locates the content in a file or swap, chooses a frame if needed, updates the page table, and resumes the instruction. To see why a fault is costly, assume a RAM hit takes 100 ns and a storage-backed fault takes 1 ms. At a 90% hit rate, `E[T] = 0.9×100 ns + 0.1×1 ms = 100.09 μs`; at 99.9%, `E[T] = 1.0999 μs`. This is an illustrative model: not every page fault reads from storage.

## OPT

OPT replaces the page whose next use is farthest in the future. In the example, before page 4 is needed, frames hold 1, 2, and 3; later references use 1 and 2 but not 3, so OPT replaces 3. OPT is an ideal lower bound, not an implementable policy, because the kernel does not know the future. Comparing a real algorithm's hit rate to OPT on the same trace shows the remaining gap.

## FIFO

FIFO replaces the page that was loaded earliest. It is simple, but an old page may still be used frequently. FIFO can exhibit **Belady's anomaly**: increasing the number of frames can increase the fault count for some reference strings.

The classic counterexample uses `1, 2, 3, 4, 1, 2, 5, 1, 2, 3, 4, 5`: FIFO has 9 faults with 3 frames but 10 faults with 4 frames. A larger cache causes more faults on this particular trace; this is **Belady's anomaly**, not a rule for all traces.

A page-reference string is commonly analyzed using three cache-miss types: **compulsory/cold-start** is the first access to a page; **capacity** occurs because there are not enough frames to hold the working set; **conflict** in hardware caches occurs because set placement is restricted. An OS page cache is commonly fully associative, so it does not have conflict misses in that set-associative sense. FIFO lacks the stack property: increasing capacity can increase misses (Belady's anomaly); LRU has a stack property, so the pages held with N frames are a subset of those held with N+1.

Comparing policies on the same trace makes the difference concrete. With 3 frames and the string `0, 1, 2, 0, 1, 3, 0, 3, 1, 2, 1`, OSTEP reports 6 hits/5 misses for OPT (54.5%), 4 hits/7 misses for FIFO (36.4%), and 6 hits/5 misses for LRU (54.5%). One Random run in the book gets 5 hits/6 misses, but the result depends on its seed. Excluding the first access to each page, the hit rates are 85.7% for OPT, 57.1% for FIFO, and 85.7% for LRU. These comparisons apply only to the stated trace and frame count.

## Random

Random chooses a victim frame at random. It is simple and can sometimes avoid a bad pattern that hurts FIFO or LRU, but results on a trace depend on the seed. In 10,000 trials on the three-frame trace above, the book reports Random reaching all 6 hits in just over 40% of trials; some trials get 2 hits or fewer. Inspect a distribution, not only one run.

## LRU and Clock

LRU replaces the page least recently used, exploiting temporal locality. Exact LRU needs to update order on every memory reference, not only on faults; doing so frequently can be expensive. Clock approximates LRU with a circular frame scan and reference bits: a recently used page receives a “second chance,” its bit is cleared, and the scan continues until it finds a page with bit 0. Random or FIFO may sometimes outperform LRU for a sequential cycle through N+1 pages when the cache holds N, so choose policies based on workload rather than intuition alone.

Recency is not frequency. **LFU** removes the least frequently used page; **MFU** removes the most frequently used; **MRU** removes the most recently used. These are distinct policies, and their names do not guarantee a fit for a workload. Locality also has two forms: **temporal locality** means a recently used page may be used again soon; **spatial locality** means accessing page `P` makes nearby pages more likely to be accessed. Locality is a useful heuristic, not a guarantee; a nearly random workload may not benefit.

### A dirty page changes the cost of choosing a victim

A reference bit says whether a page was accessed during the sampling interval; a **modified/dirty bit** says that the resident page has been written. The OS uses it to determine whether the latest contents can be discarded or must be preserved through writeback before reusing the frame. In the book's model, a clean page can be discarded and later read from its file; a dirty page must be written to storage first. The backing store depends on the page type, but two pages with the same recent-use history can still have different replacement costs.

The example below is a Clock variant that prefers pages that are both unused recently and clean. Assume the clock hand starts at `B`, scans the circular order `A→B→C→D→A`, and all reference bits are already zero:

| Frame | A | B | C | D |
| --- | --- | --- | --- | --- |
| State | clean | dirty | dirty | clean |

Clock using only reference bits could evict `B` immediately. The dirty-aware variant skips `B` and `C`, then selects clean page `D` to avoid writing it to backing storage during this replacement. If no suitable clean page exists, the algorithm still has to choose a dirty page and write it back before reusing the frame. Preferring clean pages can make the scan visit more frames; a clean page may also need to be read from its file if the application touches it again later. This is one illustrative policy, not a required ordering for every OS.

**Check your understanding:** the hand starts at `B` in the table. Why does this variant choose `D`, and does evicting `D` mean the next access is guaranteed to need no I/O? **Answer:** if their data must be preserved, `B` and `C` need writeback before their frames can be released; clean `D` can release its frame immediately. But if the application needs `D` again after its clean copy has left RAM, the OS may still have to read it from the file.

### Why not always use exact LRU?

Exact LRU must record recency on every memory reference, including instruction fetches, loads, and stores. One imagined approach is for hardware to timestamp each page, then let the kernel scan those timestamps to find the oldest page; but 4 GiB of RAM with 4 KiB pages already has about one million pages to consider. Updating on every access and scanning a large number of pages makes exact tracking impractical at that scale. Systems therefore approximate history, often with a reference/use bit that hardware sets to 1 on each access and the kernel clears when needed.

In Clock, frames form a ring and the clock hand marks the candidate. If a page's bit is 1, the kernel clears it, gives the page another chance, and advances. If the bit is 0, it selects the page as a victim. If every bit starts at 1, a pass clears them; revisiting a now-zero bit can select a victim. This approximates recency; it is not exact LRU order.

If hardware does not provide a reference bit, one software technique is to temporarily remove a page's access permission after sampling and store its real permission in kernel metadata. The next access causes a protection fault; if the attempted operation was originally allowed, the kernel records the page use, restores the correct permission, and retries the instruction. The fault is then an activity signal, not a program error. This works only when the architecture and protection mechanism can safely distinguish those cases. Sampling too often creates many traps; sampling too rarely makes almost every page appear recently used.

**Do not confuse the textbook Clock algorithm with the homework simulator's `CLOCK`.** The current `paging-policy.py` source stores a reference counter per page, increments it up to `clockbits`, and, when it needs a victim, randomly samples a frame. If the sampled page's counter is positive, the simulator decrements it and samples again; when the counter is zero, it evicts that page. A frame can be sampled again, so this is not a deterministic circular scan with a clock hand. The name `clockbits` is also easy to misread: the source compares the counter directly to this value, so `-b 2` caps it at 2, not at 3 (the maximum of a two-bit integer). When comparing `-b 1` and `-b 2`, keep the trace, cache size, and seed fixed; then change the seed to observe the random component. This describes the teaching simulator, not every kernel's Clock implementation.

## The workload determines which policy helps

The book's experiments show that no policy wins on every trace:

| Workload | Trace | What the experiment shows |
| --- | --- | --- |
| Little or no locality | 100 pages chosen at random over 10,000 accesses | LRU, FIFO, and Random perform similarly; cache size determines much of the hit rate. OPT is a stronger reference point. |
| 80–20 hot/cold | 80% of accesses go to 20% of 100 pages | LRU tends to retain the hot group better than FIFO/Random; OPT can still do better. |
| Sequential loop | Repeat `0..49` for 10,000 accesses with 49 frames | FIFO and LRU can have 0% hits; Random gets a nonzero hit rate in the example. |

### When references choose pages uniformly at random

Assume each reference independently selects one of `N=100` pages with equal probability. For an online policy such as FIFO, LRU, or RAND, the cache depends only on earlier references (and on policy randomness independent of the next draw). Once the cache is full with `C` distinct pages, the next reference therefore hits with probability `C/100`. A 10-page cache has a 10% hit chance after warm-up; a 50-page cache has a 50% chance. This is an expectation for online policies under a uniform distribution, not a hit count guaranteed for every finite trace.

OPT is an important exception: it uses future references to choose a victim, so the pages currently in the cache can depend on the next reference. The `C/N` argument does not apply to OPT. On a fixed trace, it can preserve a page that will be used soon and achieve a much higher hit rate.

To measure the size of this effect, the OSTEP simulator generated 10,000 uniform references from 100 pages for seeds `0..4`; each seed was run under FIFO, LRU, RAND, and OPT with an initially empty cache. The table reports the mean hit rate and the low-to-high range across the five traces:

| Frames | FIFO | LRU | RAND | OPT |
| ---: | ---: | ---: | ---: | ---: |
| 10 | 9.92% (9.68–10.34%) | 9.94% (9.72–10.26%) | 10.03% (9.91–10.25%) | 35.28% (35.02–35.66%) |
| 50 | 50.01% (49.55–50.61%) | 50.11% (49.44–50.78%) | 50.18% (49.65–51.08%) | 78.82% (78.53–79.18%) |
| 100 | 99.00% | 99.00% | 99.00% | 99.00% |

With 100 frames, all four policies incur 100 compulsory faults, then hit on the remaining 9,900 references. OPT's higher rates at smaller capacities come from knowing the trace in advance; they do not represent an advantage an online policy can reproduce. Five seeds illustrate only the stated simulator and workload; they do not replace the probability argument or guarantee performance on another trace.

OSTEP Figure 22.6 plots this pattern for 10,000 references: LRU, FIFO, and RAND follow nearly the same straight line as the cache grows from 1 to 100 pages; OPT is higher because it can inspect future references. Once the cache can hold all 100 pages, every policy eventually reaches a 100% hit rate after the pages have been loaded. Online policies are close because recent history cannot predict an independent, uniform draw. A finite trace can still deviate from the expectation, especially under RAND; the figure does not mean the policies always have the same fault count on a particular string.

Change the distribution and the conclusion changes: if 80% of references target 20 hot pages out of 100, hit probability is no longer just `C/100`. History can help LRU retain the hot group, as in the 80–20 workload below. The “uniform and independent” assumption is what makes the `C/N` calculation valid.

In the sequential trace, an old page is reused as soon as the loop wraps around, but LRU/FIFO may evict it first. This motivates scan-resistant policies. When misses are expensive, even a small hit-rate gain can matter; when misses are cheaper, a complex policy's metadata cost may not be worthwhile.

### A trace that makes MRU evict the page needed next

MRU is not a harmless reversal of LRU: if a program uses a hot page, touches another page, and immediately needs the hot page again, MRU can evict that hot page itself.

Consider an initially empty cache with 5 frames and the reference string `1, 2, 3, 4, 5, 6, 5, 6, 5, 6`:

| Policy | Result with 5 frames | Result with 6 frames |
| --- | --- | --- |
| FIFO, LRU, or OPT | 6 faults, 4 hits | 6 initial faults, then 4 hits |
| MRU | 10 faults | 6 initial faults, then 4 hits |

After the first five references, the frames contain `1, 2, 3, 4, 5`. On reference `6`, MRU evicts `5` because it was used most recently. The next reference to `5` faults and evicts `6`; the two hot pages keep evicting each other even though both are reused. FIFO/LRU evict an older page from `1..4`, while OPT knows those pages are never used again in this trace, so they preserve `5` and `6`. Increasing the cache from 5 to 6 frames (20%) holds this example's entire working set; every policy then has only the six compulsory faults.

FIFO and LRU have a different worst case: repeat the cycle `1, 2, 3, 4, 5, 6` with 5 frames. Once the cache is full, each page is evicted just before the cycle reaches it again, so every later access faults. With 6 frames, the cycle fits: the first six accesses fault, and the rest hit. These results belong to these two traces; increasing a cache by 20% is not a general rule. Analyze the workload's working set separately.

#### Check the worst-case traces with the simulator

Running both traces with an initially empty cache in the OSTEP homework simulator gives:

| Trace and policy | 5 frames | 6 frames |
| --- | --- | --- |
| Repeat the `1,2,3,4,5,6` cycle twice; FIFO | 0 hits, 12 faults | 6 hits, 6 faults |
| Same cycle; LRU | 0 hits, 12 faults | 6 hits, 6 faults |
| `1,2,3,4,5,6,5,6,5,6`; MRU | 0 hits, 10 faults | 4 hits, 6 faults |

In all three cases, one additional frame makes the cache large enough for the example's working set; the remaining faults are the initial loads. This verifies these three strings, not a rule that a 20% cache increase always prevents thrashing.

You can inspect the MRU trace with the [OSTEP homework simulator](https://github.com/remzi-arpacidusseau/ostep-homework/tree/master/vm-beyondphys-policy): `./paging-policy.py --addresses=1,2,3,4,5,6,5,6,5,6 --policy=MRU --cachesize=5 -c`. The simulator source contains an MRU branch even though the policy list in its README currently omits the name. This is a detail of a teaching simulator, not a recommendation to use MRU in a production operating system.

ARC adapts between two signals: pages used recently and pages used frequently. Its goal is to preserve likely reuse while preventing one large scan from evicting the entire hot set. This is one policy design that can be compared with algorithms based on recency or frequency.

### Current Linux: Multi-Gen LRU and memory pressure

Linux has Multi-Gen LRU (MGLRU), which groups pages into generations that represent how recently they were accessed. The kernel observes reuse and uses refault rates to adjust how it protects or reclaims anonymous pages and the page cache. Replacement is therefore more than finding the “oldest page”: the kernel balances the cost of rereading files, swapping, writing dirty pages, and reacting quickly when RAM is under pressure.

A clean page can be discarded and read from its file again; a dirty page must be written to backing storage before its frame is reused. The kernel weighs that write cost along with access history: an old dirty page may not be the cheapest victim when a clean alternative exists. If supported by the kernel, MGLRU state can be inspected at `/sys/kernel/mm/lru_gen/enabled`; configuration and defaults depend on the kernel. `/proc/pressure/memory` reports time tasks spend stalled by memory pressure. See the [MGLRU documentation](https://docs.kernel.org/admin-guide/mm/multigen_lru.html) and [Pressure Stall Information](https://docs.kernel.org/accounting/psi.html).

## Other virtual-memory policies

Page replacement chooses a victim; the OS must also decide when to load a page and when to write it to backing storage. **Demand paging** waits for the first access; **prefetching** loads ahead based on predicted locality. A wrong guess wastes I/O and RAM. When several dirty pages need writing, grouping writes into a batch (clustering) can be more efficient than many small writes on some storage devices.

## Count faults correctly

The result depends on the initial frames, loading rules, whether first-access faults are counted, and the reference string. Changing one variable in a program may touch several pages. Fault count is not directly equal to runtime because page source, cache, device, and concurrency differ.

OPT is useful as a simulation benchmark when the future trace is known, not as a direct replacement policy for a general-purpose kernel. When reporting a fault rate, record the trace, frame count, initial state, Random seed, and whether compulsory faults are included.

### Build a page trace from a real application

Chapter 22's homework suggests using Valgrind Lackey to observe almost every memory access made by a program. Run the application with input representative of the workload you want to study:

```sh
valgrind --tool=lackey --trace-mem=yes --basic-counts=no \
  --log-file=lackey.log -- ./my-app input.dat
```

With `--trace-mem=yes`, Lackey records the address and size of almost every memory access; the log can be immense. Read the output format for the Valgrind version you use and extract its access records. Do not mistake the summary instruction counters for addresses. To match the homework, include both instruction references and data accesses; if you only want data, filter consistently and state that choice. The trace is nearly complete, not exact, and Lackey documents specific limits: it does not trace kernel code, and kernel-side reads or writes of syscall buffers can be absent. Addresses seen under Valgrind may differ from a native run, and Lackey documents cases where an access can be misrepresented, such as some x86 `bts`, `btc`, and `btr` instructions. The trace also does not provide virtual-to-physical frame mappings. It is useful for studying relative locality in the instrumented run, but it is not a complete record of every hardware access or evidence of actual page faults. Valgrind traces only the top-level process by default; add `--trace-children=yes` only when child-process activity belongs in the experiment.

Choose a page size `P` that matches the system you want to model; on Linux, `getconf PAGESIZE` reports the base page size of the running machine. For a page size of `P` bytes, an access beginning at address `a` and spanning `n` bytes touches pages from `floor(a/P)` through `floor((a+n−1)/P)`. If `P=2^k`, the VPN of the first byte is `a >> k`. For example, with 4 KiB pages, an access at `a=0x12FFF` of `n=4` touches VPNs `0x12` and `0x13`: three bytes are in the first page and the last byte is in the next. Converting only the starting address would miss that second page when an access crosses a boundary. A single page size is a model assumption; systems using huge pages may need separate analysis.

Parsing the log depends on Lackey's output format. Once the parser has produced `(address, size)` pairs in trace order, the address-to-page conversion can look like this:

```python
def pages_touched(address, size, page_size):
    if size <= 0:
        raise ValueError("access size must be positive")
    first = address // page_size
    last = (address + size - 1) // page_size
    return range(first, last + 1)

with open("pages.txt", "w") as output:
    for address, size in access_records:
        for vpn in pages_touched(address, size, page_size=4096):
            output.write(f"{vpn}\n")
```

This snippet performs only the address conversion; it is not a parser for every log version. `access_records` must be extracted according to the Valgrind version in use. Replace `4096` with the page size chosen above.

#### Stream a long trace

The procedure above writes both the Lackey log and the page list to disk; for a large run, both files can grow quickly. Valgrind can send its commentary to a dedicated file descriptor with --log-fd=N. Connect that descriptor to a line-oriented parser through a pipe or FIFO, then convert each record to VPNs as it arrives. The parser still has to recognize the Lackey format for the version in use and ignore summary lines that are not memory references; Valgrind does not provide this parser. The Valgrind manual warns that this descriptor can conflict with one used by the client program, so choose an unused descriptor and keep the application's own log separate.

As each VPN passes through the parser, update an LRU simulator for every capacity under study: each capacity keeps its own recency state and hit/miss counters. For each selected working-set window, keep a queue of at most Δ VPNs and a frequency map; when a VPN leaves the window, decrement its frequency and reduce the distinct-page count if that frequency reaches zero. Keep only the largest observed count if you do not need the full time series. This avoids storing the raw log and the complete pages.txt file, but state still grows with the sum of cache capacities and window lengths. Exact OPT needs future references, so a purely streaming pass cannot simulate it unless you retain a compact VPN sequence for a later pass.

Streaming does not make the measurement free: Lackey still instruments nearly every access; the parser and pipe use CPU, and backpressure can slow the instrumented program if the parser falls behind. Do not use runtime under Lackey to infer native speed. To explore the workflow or limit the cost, collect a fixed-length prefix like the sample below and label it as a prefix rather than the complete run.

Try changing the input: with `P=4096`, an access starting at `0x4FFE` and spanning 8 bytes should produce two lines, `4` and `5`. The first byte is in page 4; the last byte is `0x5005`, in page 5. If the same access is only 2 bytes long, it ends at `0x4FFF`, so it produces only page 4.

Write each VPN in decimal on its own line in `pages.txt`, preserving trace order. Then run the same trace with a chosen cache capacity:

```sh
./paging-policy.py --addressfile=pages.txt --policy=LRU \
  --cachesize=32 --seed=0 --compute --notrace
```

Repeat with capacities such as `4, 8, 16, 32, 64`; keep the trace and policy fixed for a fair comparison. Plot frame count on the x-axis and hit rate on the y-axis. To find the smallest cache that meets a target, first choose an application-specific threshold, such as 95%, then find the first capacity that reaches it. Each simulator input line is one **page reference**, while capacity is measured in pages/frames, not bytes. For `RAND` and the homework's `CLOCK` variant, keep the seed fixed while comparing capacities, then vary seeds separately to observe variation.

This graph is a hit-rate-versus-capacity curve; it is not itself the definition of a working set. For a window of `Δ` references, the working set at time `t` is the set of distinct VPNs appearing in the most recent `Δ` references; its size is the number of elements in that set. Plot that size over time for a fixed `Δ` to see how page demand changes. Do not call the capacity that reaches 95% a working-set size unless the window and calculation are specified.

The simulation describes a policy applied to the captured trace; it does not directly predict runtime or the actual kernel's replacement behavior. The trace depends on input, execution phase, libraries, and which processes are followed; the selected page size is also a model assumption. Real page faults additionally depend on residency, the page source, dirty-page writeback, prefetching, other processes, and kernel decisions.

### A real trace sample: GNU `ls`

To see the workflow end to end, I measured `/bin/ls -1` in a Debian 13 ARM64 container, using Valgrind Lackey 3.24.0 and a 4096-byte page size. The test directory contained eight small files. A sample trace record looks like `I  0401b2c0,4`: access kind, address, and byte count. In this output the address has no `0x` prefix. `I`, `L`, `S`, and `M` mean instruction fetch, data load, data store, and modify; one `M` is counted as a read followed by a write. Output formats can differ by version, so a parser must match the version being run.

Lackey produces too much output for an uncomplicated full run: the log passed 2 GB in under a minute. The reader therefore streamed the output and stopped after exactly the first 100,000 page references. This is a **trace prefix**, not the complete run. The prefix touched 64 distinct VPNs; LRU produced these results, starting with an empty cache:

![LRU hit rate as cache capacity grows on the 100,000-reference prefix](/images/notes/operating-system/page-replacement-hit-rate-en.svg)

The frame axis doubles at each tick. The 95% line is an illustrative target. On this prefix, four frames are the first tested capacity above it; three frames were not measured. The table below preserves the exact hit and miss counts so the curve can be checked.

| Frames | Hits | Misses | Hit rate |
| ---: | ---: | ---: | ---: |
| 1 | 47,634 | 52,366 | 47.63% |
| 2 | 92,263 | 7,737 | 92.26% |
| 4 | 97,399 | 2,601 | 97.40% |
| 8 | 98,872 | 1,128 | 98.87% |
| 16 | 99,560 | 440 | 99.56% |
| 32 | 99,842 | 158 | 99.84% |
| 64 | 99,936 | 64 | 99.94% |

With an illustrative 95% target, four frames are the first tested capacity to clear the threshold; three frames were not tested, so this does not prove that four is the smallest possible capacity. The largest number of distinct VPNs in a sliding working-set window was:

| Window `Δ` (references) | Maximum distinct VPNs in a window |
| ---: | ---: |
| 1 | 1 |
| 10 | 6 |
| 100 | 13 |
| 1,000 | 29 |
| 10,000 | 45 |
| 50,000 | 63 |

This does not conflict with the 99.56% hit rate at 16 frames: working-set size counts each VPN once per window, while hit rate counts every access. A small hot set can be referenced repeatedly. This is only an illustration from one short program, one container, and one trace prefix; it does not represent `ls` on every machine or another application's workload.

**Check yourself:** why can a 50,000-reference window contain 63 distinct VPNs while a 16-frame cache still gets a 99.56% hit rate over the prefix? **Answer:** 63 is the maximum number of distinct pages in a window, not the number used equally often. Repeated accesses to a small hot set can account for nearly all references; sparse cold pages make the working set wider while causing few misses.

## Practice: which policy fits which trace?

One simple locality trace with 5 frames is `0,1,2,3,4, 0,1,2,3,5, 0,1,2,3,6`. Pages `0..3` are the hot group, referenced 12 times; pages `4,5,6` each appear once. With LRU, the first five references fault while loading `0..4`; the next four hot references hit; `5` faults and evicts cold page `4`; the next four hot references hit again; and `6` faults and evicts `5`. The total is 7 faults and 8 hits. The trace shows LRU preserving the hot group after the cache is warmed. On a new cold-page fault while the cache holds four hot pages and one cold page, RAND has a `4/5` chance of evicting a hot page and a `1/5` chance of evicting the cold page. If it evicts a hot page, the next hot loop faults; LRU selects the older cold page. This explains why this trace tends to favor LRU, not a guarantee that LRU wins on every trace.

Keep the trace and cache fixed to compare LRU with RAND. RAND depends on its seed, so one run does not represent every run. For example: `./paging-policy.py --addresses=0,1,2,3,4,0,1,2,3,5,0,1,2,3,6 --policy=LRU --cachesize=5 --seed=0 -c`. Replace the policy with `RAND` or `CLOCK --clockbits=1`, then try `--clockbits=2` and several seeds. Interpret the result using the simulator model described above. Then create another nearly random trace and another local trace; run FIFO, LRU, MRU, RAND, CLOCK, and OPT, record the seed and fault count, and plot faults against cache size.

To see how seeds change the result, the same 15-reference trace was run with a five-frame cache and seeds `0–9`. LRU has 7 misses. For randomized policies, the table lists total misses in seed order; the mean and min–max range describe only these ten runs:

| Policy | Misses for seeds `0,1,…,9` | Mean | Range |
| --- | --- | ---: | ---: |
| LRU | `7` (unchanged by seed) | `7.0` | `7–7` |
| RAND | `7, 8, 7, 9, 8, 8, 8, 8, 8, 8` | `7.9` | `7–9` |
| CLOCK, `clockbits=1` | `9, 8, 7, 8, 8, 8, 8, 9, 9, 9` | `8.3` | `7–9` |
| CLOCK, `clockbits=2` | `8, 8, 7, 9, 8, 8, 8, 11, 7, 7` | `8.1` | `7–11` |

LRU also matches OPT at 7 misses on this particular trace: it preserves the four hot pages `0..3` and replaces the oldest cold page with each new cold page. RAND and CLOCK sometimes evict a hot page, causing a miss when it is touched again. This does not establish that LRU always wins; it is one short locality workload over ten seeds. Here, `clockbits` caps a counter in this simulator; its CLOCK implementation randomly samples a resident page, rather than using a deterministic hand as in the textbook model.

When reading results, check three things: does OPT provide the ideal lower bound; does FIFO show Belady's anomaly on any trace; and do LRU/Clock benefit from reuse in the local trace? Vary the size of the frequently used page group to see how a growing working set needs more frames. Do not conclude from one trace: the access sequence determines which policy helps.

### OSTEP homework: is each reference a hit or a miss?

Chapter 22's homework asks you to generate ten page references for each seed `0`, `1`, and `2`, then run FIFO, LRU, and OPT. With the checked simulator version, the equivalent command is `python3 paging-policy.py --seed=0 --numaddrs=10 --policy=FIFO --cachesize=3 --maxpage=10 --compute`; change the seed and policy for the other cases. By default, the cache starts empty and has three frames; `maxpage=10` generates page IDs from `0` through `9`. Each H/M sequence below aligns with the references in the same row.

| Seed | Page references | FIFO: H/M per access | LRU: H/M per access | OPT: H/M per access |
| --- | --- | --- | --- | --- |
| `0` | `8, 7, 4, 2, 5, 4, 7, 3, 4, 5` | `M M M M M H M M M M` — 1 hit, 9 misses | `M M M M M H M M H M` — 2 hits, 8 misses | `M M M M M H H M H H` — 4 hits, 6 misses |
| `1` | `1, 8, 7, 2, 4, 4, 6, 7, 0, 0` | `M M M M M H M M M H` — 2 hits, 8 misses | `M M M M M H M M M H` — 2 hits, 8 misses | `M M M M M H M H M H` — 3 hits, 7 misses |
| `2` | `9, 9, 0, 0, 8, 7, 6, 3, 6, 6` | `M H M H M M M M H H` — 4 hits, 6 misses | `M H M H M M M M H H` — 4 hits, 6 misses | `M H M H M M M M H H` — 4 hits, 6 misses |

For seed `0`, the first five references `8,7,4,2,5` all miss because the cache holds only three pages. The sixth reference is `4`: FIFO still has `4`, so it hits; LRU also hits and moves `4` to the most-recently used end; OPT hits because `4` is resident. Before the seventh reference `7`, FIFO evicted `7` when it loaded page `5`; LRU also evicted `7` on the page-`5` miss; OPT kept `7` because it knows the page is needed next. The policies differ because they retain different pages, not because they count hits differently.

For these short traces, OPT never has more misses than FIFO or LRU. OPT knows the rest of this exact reference string, so it is an ideal comparison bound. But seed `2` gives all three policies six misses, while seeds `0` and `1` separate their results. Ten references cannot rank policies for a real workload; these traces teach you how to simulate and update cache state.

The results were generated with the homework simulator at blob `4f8eca5f0df51470e8a6fde4f4f86a598b80cedb`. Hold the seed, number of references, page range, and cache size fixed when comparing policies on the same trace. Changing the seed changes the workload, not just the policy.

## Summary

- OPT is an ideal lower bound; FIFO is simple but ignores locality.
- LRU exploits recency; Clock approximates it with reference bits. Protection faults can sample page use when hardware lacks a bit, at the cost of traps.
- Belady's anomaly shows FIFO can fault more with additional frames.
- Fault counts require clear assumptions.
- Runtime latency depends on the page source and I/O layers.

## Check your understanding

**Does LRU always have fewer faults than FIFO for every string?** Do not generalize without comparing the specific policies and trace.

**Why do FIFO/LRU/OPT have the same miss count for one seed but not another?** Repeated pages occur at different positions; that order determines which pages each policy retained or evicted. Keep the reference string fixed when comparing policies.

**Can a kernel use OPT?** It does not know future references.

**Why does MRU fault repeatedly on `..., 5, 6, 5, 6` with 5 frames?** On each miss it evicts the page used at the previous step. Once the working set fits in 6 frames, both `5` and `6` stay resident, so this trace has only compulsory faults.

**Does fewer page faults always mean faster execution?** Not necessarily; fault costs differ.

**Without a reference bit, how could a kernel learn that a page was touched?** If page protection allows it, the kernel can temporarily revoke access, catch the next valid access as a protection fault, record the use, and restore permission. Each such sample costs a trap.

## Read next

When the working set exceeds RAM, even a good policy cannot prevent thrashing.

## Sources checked

Foundation: OSTEP Chapter 22 on page-replacement policies and the homework on page 267; Chapter 23 §23.4's reference-bit aside on PDF page 273 explains sampling page use with protection faults when hardware lacks a bit. The [paging-policy simulator homework and source](https://github.com/remzi-arpacidusseau/ostep-homework/tree/master/vm-beyondphys-policy) supports the trace analysis in this note. Lackey trace generation and its limitations are documented in the [Valgrind User Manual: Lackey](https://valgrind.org/docs/manual/lk-manual.html); directing commentary to a dedicated file descriptor is documented in the [Valgrind Core Manual](https://valgrind.org/docs/manual/manual-core.html). Current Linux reclaim behavior is documented in [Multi-Gen LRU](https://docs.kernel.org/admin-guide/mm/multigen_lru.html) and [Pressure Stall Information](https://docs.kernel.org/accounting/psi.html).
