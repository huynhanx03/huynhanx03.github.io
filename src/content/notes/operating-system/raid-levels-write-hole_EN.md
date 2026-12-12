---
title: "RAID levels and the parity write hole"
category: "Operating System"
tags: ["storage", "raid", "parity", "durability"]
description: "Calculate capacity for common RAID layouts and understand degraded mode, parity write holes, and cache protection."
updated: 2026-10-29
translationKey: "operating-system/raid-levels-write-hole"
---

To a filesystem, a RAID usually looks like a sequence of readable and writable blocks. When it receives a logical I/O, the controller or software RAID maps the logical block to one or more physical I/Os; an application can use the array without knowing how its drives are combined. Inside, a hardware RAID may include a processor running firmware, DRAM for buffering, nonvolatile memory to protect writes, and logic for parity calculations. A RAID level describes the main data layout, not the whole controller, cache, or failure semantics. The comparisons below use the fail-stop model: each drive is either working or permanently failed, and the system detects the failure. This model omits unreadable sectors on an otherwise working drive and silent corruption; those require other checking and recovery mechanisms.

## Striping and chunk size

RAID 0 distributes blocks among drives for parallelism but has no redundancy: losing one member can lose the whole array. With a one-block chunk and `N` drives, logical block `A` is on disk `A % N`, at offset `A / N` (integer division). If each chunk contains `C` blocks, compute `q = floor(A / C)`: the disk is `q % N`, and the physical offset is `floor(q / N) × C + (A % C)`. For `N = 4`, `C = 2`, and logical block `A = 14`, `q = 7`, so the block is on disk `3`, at offset `2` on that drive. All divisions in this mapping are integer divisions.

Small chunks let a large request span several drives and increase parallelism within that request. If the request is split into parallel pieces, its latency also depends on the slowest participating drive. Large chunks keep more consecutive data on one drive; a single request may touch fewer drives, while multiple independent requests can still run in parallel. Choose a chunk size based on workload and request size; there is no best value for every array.

## Nominal capacity

For `N` drives, each with `B` blocks:

- RAID 0: about `N × B`, no redundancy.
- RAID 1 with two copies: about `(N × B) / 2` usable blocks.
- RAID 5: about `(N - 1) × B`, usually tolerates one member failure.
- RAID 6: about `(N - 2) × B`, usually tolerates two member failures.
- RAID 10: commonly about `(N/2) × B` for an even drive count; failure tolerance depends on the pattern.

Filesystem metadata, reserved space, spares, and unequal drive sizes make usable capacity differ from this quick estimate.

## Estimating throughput from one drive

Latency tells us how long one request takes; throughput tells us how much data a system completes over time. The two change with the workload. With sequential access, most time may go to transferring data. With random access, seek and rotational delay often dominate.

Let `S` be one drive's bandwidth under sequential transfers, and `R` its throughput under a stream of small random requests. The book uses an average seek time of `7 ms`, average rotational delay of `3 ms`, and a transfer rate of `50 MB/s`:

- A sequential `10 MB` request takes about `7 + 3 + 200 = 210 ms`, because transferring `10 MB` at `50 MB/s` takes `200 ms`. Thus `S ≈ 10 MB / 0.210 s ≈ 47.62 MB/s`, close to the drive's peak rate.
- A random `10 KB` request takes about `7 + 3 + 0.195 = 10.195 ms`. Under the book's KB/MB convention and rounding, `R ≈ 0.981 MB/s`. Positioning time makes throughput much lower even though the transfer itself is small.

These are the book's model calculations, not a benchmark of a modern drive. When comparing arrays, keep the workload definition, request size, concurrency, and units consistent.

In a two-copy RAID 1 model with both copies in sync, a write must update both; when it is acknowledged still depends on the implementation and cache policy. If power fails after one copy is written but before the other, the copies can diverge. One solution is to durably log the update intent first, then write the copies; after restart, recovery replays an incomplete update. A hardware controller may keep this log in nonvolatile RAM instead of writing a separate disk log for every operation. This is one design, not a property we can infer from the RAID 1 label.

Reads can choose either copy, so multiple random reads may be distributed; writes must update every copy. However, sequential reads do not necessarily reach the bandwidth of all drives. If consecutive blocks are read from different members, each drive in a pair may receive one block and then wait through a skipped block on the surface; in the book's model, throughput is about `(N/2) × S`. Random reads can be distributed more evenly and approach `N × R`.

RAID 10 commonly stripes across mirror pairs; RAID 01 commonly mirrors two striped groups. Their layouts affect which combination of failed drives loses data, so `RAID 1+0` and `RAID 0+1` should not be treated as the same arrangement.

RAID 4 reserves one drive for parity; each stripe on the others contains data blocks. Bitwise XOR can reconstruct one lost block: XOR the readable data blocks with parity to recover the missing block. RAID 5 uses the same idea but rotates the parity drive across stripes. Both have nominal capacity `(N - 1) × B` and, in the fail-stop model, tolerate one failed drive.

Parity is calculated bit by bit across blocks. If `P_old = C0 XOR C1 XOR C2 XOR C3`, replacing `C2` with `C2_new` gives `P_new = P_old XOR C2_old XOR C2_new`. For example, `0 XOR 0 XOR 1 XOR 1 = 0`; changing `C2` from `1` to `0` makes the new parity `0 XOR 1 XOR 0 = 1`. XOR each bit of the block; a whole block is not represented by one number.

A full-stripe write can avoid reading old data: the controller calculates parity from all new data blocks, then writes the data and parity blocks in parallel. A small write often lacks all the data needed. With read-modify-write, the controller reads the old data and parity, calculates new parity with the formula above, then writes new data and parity: two reads and two writes, or four physical I/Os for one logical write in the basic model.

There is another method, additive parity: read every unchanged data block, XOR them with the new data to calculate parity, then write the data and parity. If `N` includes the parity drive, this uses `N - 2` reads and two writes, for `N` I/Os total; read-modify-write uses four. By I/O count, additive is cheaper when `N < 4`, they tie at `N = 4`, and read-modify-write uses fewer I/Os when `N > 4`. I/O count alone does not determine latency when the methods permit different parallelism.

In RAID 4, every stripe stores parity on the same drive. Two small writes to different stripes may use separate pairs of data drives, but they still contend for the parity drive. Each logical write reads and then writes parity, so that drive serializes updates and becomes a bottleneck. If one drive sustains throughput `R`, those two parity operations per logical write cap ideal small-write throughput at about `R/2`, even as data drives are added.

RAID 5 rotates parity across stripes. For example, a write to block `1` and its parity on disk `4`, and a write to block `10` and its parity on disk `2`, may use disjoint drive pairs and proceed in parallel. With many independent writes distributed evenly, the drives can stay relatively balanced; because each logical write still creates four physical I/Os, ideal small-write throughput is about `(N/4) × R`. RAID 5 spreads the bottleneck; it does not remove the four I/Os required by each small write.

## Compare levels under the same model

Assume `N` identical drives, each with `B` blocks; `S` and `R` are one drive's sequential and random throughput; `T` is the latency of one I/O to one drive. The table uses the book's simplified model: enough concurrent requests to use parallelism, with controller, cache, filesystem, and rebuild overhead ignored.

| Level | Usable capacity | Sequential read/write | Random read | Random write |
| --- | --- | --- | --- | --- |
| RAID 0 | `N × B` | `N × S` / `N × S` | `N × R` | `N × R` |
| RAID 1, two copies | `(N × B) / 2` | `(N/2) × S` / `(N/2) × S` | `N × R` | `(N/2) × R` |
| RAID 4 | `(N - 1) × B` | `(N - 1) × S` / `(N - 1) × S` | `(N - 1) × R` | `R / 2` |
| RAID 5 | `(N - 1) × B` | `(N - 1) × S` / `(N - 1) × S` | `N × R` | `(N/4) × R` |

RAID 0 tolerates no drive failure; RAID 1 guarantees one and may tolerate more if failures occur in different mirror pairs; RAID 4/5 tolerate one in the standard model. For a single request, the book approximates read latency as `T` for all four levels; RAID 0/1 write latency is `T`, while RAID 4/5 write latency is `2T`. Mirrored writes run in parallel but wait for the slower copy; parity updates read old values before the write phase.

The model suggests trade-offs; it does not promise product performance. RAID 0 favors throughput and capacity when redundancy is not required. RAID 1 suits random reads and recovery from a single drive failure, at a capacity cost. RAID 5 saves capacity compared with mirroring but performs worse on small writes. Large sequential writes can use full-stripe writes on RAID 4/5. Real workloads mix request types, so compare the same trace and configuration.

## Measure a real workload

Run `fio` against a test file on a filesystem backed by the array. Choose a block size, read/write mix, concurrency, and run time that resemble the real workload. Record IOPS, throughput, and latency percentiles such as p50 and p99; compare the same settings on a healthy array and during rebuild in an isolated test environment. When comparing RAID 5 with mirroring, account for capacity, parity work on small writes, and failure tolerance. RAID 1 can distribute some reads across copies but still has to update every copy on writes. RAID 0 is suitable only when lack of redundancy is acceptable. See the [fio documentation](https://fio.readthedocs.io/en/latest/fio_doc.html) for workload, runtime, and latency controls.

## Questions beyond the comparison table

The chapter also names RAID 2/3 in the original taxonomy, RAID 6 for tolerating multiple drive failures, hot spares that can start replacing a failed drive, performance in degraded mode or during rebuild, and software RAID. It flags these as topics to consider; it does not provide enough of a model here for a quantitative comparison. [Rebuilds, scrubbing, and failure modes](/en/notes/operating-system/raid-rebuild-scrubbing-and-failure-modes/) explains the rebuild window and latent sector errors; hot-spare and consistency policies still depend on the implementation. Do not treat the fail-stop table above as a guarantee for every array.

## The parity write hole

Parity must remain consistent with the data in its stripe. Power loss between data and parity writes can leave a mismatch; during rebuild, incorrect parity can recreate incorrect data. On Linux md, distinguish the consistency policies: a `bitmap` helps limit the regions that need resync; a `journal` records transactions for replay after an unclean shutdown; RAID 5 can use a Partial Parity Log (PPL) to close the write hole. PPL records partial parity before dispatching writes, helping restore consistency after a crash, but it does not protect in-flight data from loss; md also does not allow PPL and a write-intent bitmap together. See the [md RAID documentation](https://docs.kernel.org/admin-guide/md.html#consistency-policy) and [PPL documentation](https://docs.kernel.org/driver-api/md/raid5-ppl.html). The exact protection depends on the RAID implementation.

RAID may report degraded mode and keep running, but prolonged operation increases risk. Drive replacement, scrubbing, and rebuilds should follow a runbook; do not pull a drive based only on a blinking light without confirming its slot.

## Reliability is not end-to-end durability

RAID tolerates some drive failures, but applications still need correct flush/ordering, filesystem consistency, and backups. A controller configured incorrectly may acknowledge a write while data remains in volatile cache.

### Simulator exercise: trace mapping and I/O cost

Chapter 38's homework (PDF p. 458) uses `raid.py` to connect three questions: where a logical block lands, which physical operations a request creates, and how their distribution affects completion time. The tables below use the simulator shipped with [OSTEP's exercise](https://github.com/remzi-arpacidusseau/ostep-homework/tree/master/file-raid). They describe this teaching model, not a real-drive benchmark.

#### 1. Map one logical block across RAID levels

With four drives, a 4 KiB chunk, one block per request, seed `0`, and address range 0–19, the simulator generates logical blocks `16, 8, 10, 15, 9`. `D2/5` means drive 2 at physical offset 5. The table shows where each read request's data lives; RAID 1 reads one mirror copy, and parity is not counted as user data.

| Logical block | RAID 0 | RAID 1 | RAID 4 | RAID 5 left-symmetric | RAID 5 left-asymmetric |
| ---: | --- | --- | --- | --- | --- |
| 16 | D0/4 | D0/8 | D1/5 | D0/5 | D1/5 |
| 8 | D0/2 | D0/4 | D2/2 | D0/2 | D3/2 |
| 10 | D2/2 | D1/5 | D1/3 | D1/3 | D1/3 |
| 15 | D3/3 | D3/7 | D0/5 | D3/5 | D0/5 |
| 9 | D1/2 | D2/4 | D0/3 | D1/3 | D1/3 |

Each row can be calculated from the block number. Let `D` be the number of drives, `b` a logical block, `c` the number of blocks per chunk, `q = floor(b/c)` the chunk containing the block, and `r = b mod c` its position within that chunk.

- **RAID 0:** drive `q mod D`, offset `floor(q/D) × c + r`.
- **RAID 1:** mirror-pair index `p = q mod (D/2)` selects drives `2p` and `2p+1`; their shared offset is `floor(q/(D/2)) × c + r`. The simulator reads one copy and chooses the drive from the physical offset.
- **RAID 4:** data drive `q mod (D−1)`, offset `floor(q/(D−1)) × c + r`; parity stays on drive `D−1`.
- **RAID 5:** let `s = floor(q/(D−1))`, `col = q mod (D−1)`, and `rotate = s mod D`. Let `p = D−1−rotate`: parity is on drive `p`, and the offset is `s × c + r`. Left-asymmetric chooses data drive `col + 1` when `col ≥ p`, and `col` otherwise; left-symmetric chooses `(col−rotate) mod D`.

The two RAID 5 layouts hold the same data and parity but order data columns differently. They can therefore place the same logical block on different drives, as block 16 illustrates.

There is a useful README/source discrepancy: the README says RAID 1 chooses a read copy based on the logical block's parity; the actual `raid.py` source chooses based on `physical offset % 2`. For example, logical block 10 is even, but its physical offset is 5, so the source reads from the second drive in mirror pair D0–D1. This is a simulator rule, not a required RAID 1 read-balancing algorithm.

#### 2. A larger chunk changes where data meets

For four-drive RAID 0, logical blocks 0–7 map as follows. A 4 KiB chunk contains one block; an 8 KiB chunk contains two.

| Logical block | 4 KiB chunk | 8 KiB chunk |
| ---: | --- | --- |
| 0 | D0, offset 0 | D0, offset 0 |
| 1 | D1, offset 0 | D0, offset 1 |
| 2 | D2, offset 0 | D1, offset 0 |
| 3 | D3, offset 0 | D1, offset 1 |
| 4 | D0, offset 1 | D2, offset 0 |
| 5 | D1, offset 1 | D2, offset 1 |
| 6 | D2, offset 1 | D3, offset 0 |
| 7 | D3, offset 1 | D3, offset 1 |

A larger chunk keeps more adjacent data on one drive. A small request may therefore use fewer drives, while a sufficiently large request can still span several. Chunk size does not remove data; it changes the degree of parallelism and the I/O shape visible to lower layers.

#### 3. “Reverse” output is not a unique inverse mapping

The `-r` flag asks the simulator to print physical operations instead of the logical-operation line. Use that output to inspect which reads and writes a request produced, especially for parity updates. It changes presentation: the source still runs the RAID mapping forward and does not uniquely infer the original request from the physical operations. Different logical schedules can produce the same set of operations, so `-r` is not a two-way mapping decoder.

#### 4. How many I/Os do reads and writes create?

Consider one aligned request starting at logical block 0, with four drives and a 4 KiB chunk. Each cell is the total number of physical operations generated by one read request or one write request. For RAID 4/5 writes, the simulator applies its parity rule: when enough of a stripe changes, it reads unchanged blocks to compute new parity; otherwise it reads old data and old parity.

| Request size | RAID 0: read / write | RAID 1: read / write | RAID 4: read / write | RAID 5: read / write |
| ---: | ---: | ---: | ---: | ---: |
| 8 KiB | 2 / 2 | 2 / 4 | 2 / 4 | 2 / 4 |
| 12 KiB | 3 / 3 | 3 / 6 | 3 / 4 | 3 / 4 |
| 16 KiB | 4 / 4 | 4 / 8 | 4 / 8 | 4 / 8 |

With four drives, a parity stripe contains three data blocks. An aligned 12 KiB write therefore covers exactly one stripe: RAID 4/5 writes three data blocks and parity without reading old data. An 8 KiB request changes only part of a stripe; a 16 KiB request covers one stripe and reaches into the next. I/O cost depends on request size as well as its starting address and stripe boundaries.

### Reading `raid.py` timing results

Timing mode `-t` uses a deliberately small model: 4 KiB blocks, 100 tracks with 100 blocks per track on each drive, a 10 ms seek, and 0.1 ms to transfer one block. Each drive processes operations in enqueue order; array completion time is the slowest drive's time. In the source, a jump shorter than 100 blocks or within the same track adds only distance × 0.1 ms; a longer jump adds a seek and a block transfer. This helps expose the busiest drive, but does not model a complete controller/queue, fixed per-command costs, cache, flushes, parity computation, or firmware.

The following values are output from the upstream `raid.py` run with fixed seed `1`; requests are 4 KiB unless a different size is stated. Values are milliseconds. They support comparisons inside this model, not predictions for a real array. To reproduce one random-write row, run the command below; change `-w 100` to `-w 0` for reads, then vary `-D` and `-L` to compare drive counts and RAID levels. For Q8, use `-W seq` and change `-S` and `-n` as shown in the table.

```sh
python3 raid.py -s 1 -D 4 -C 4k -n 100 -S 4k -W rand -R 10000 -w 100 -L 5 -t -c
```

#### 5–7. Change drive count and read/write mix

Each workload has 100 random requests. As drive count grows, RAID 1 uses an even number of drives to form mirror pairs.

| Drives | RAID 0 read | RAID 1 read | RAID 4 read | RAID 5 read |
| ---: | ---: | ---: | ---: | ---: |
| 2 | 492.8 | 498.5 | 1,002.3 | 498.5 |
| 4 | 263.6 | 264.6 | 414.1 | 263.9 |
| 8 | 140.9 | 142.2 | 187.1 | 141.9 |
| 16 | 75.0 | 82.5 | 97.6 | 76.0 |

| Drives | RAID 0 write | RAID 1 write | RAID 4 write | RAID 5 write |
| ---: | ---: | ---: | ---: | ---: |
| 2 | 492.8 | 1,002.3 | 1,002.3 | 1,002.3 |
| 4 | 263.6 | 492.8 | 977.1 | 552.6 |
| 8 | 140.9 | 263.6 | 957.2 | 296.1 |
| 16 | 75.0 | 140.9 | 885.5 | 185.7 |

For this seed and trace, RAID 4 becomes much slower on writes: every parity update goes to one fixed drive. Adding drives spreads data work, but the parity drive still processes all parity operations, so that bottleneck remains. RAID 5 rotates parity among drives; writes still cost more than RAID 0, but parity work is not pinned to one drive. RAID 1 writes both copies. This explains the selected trace; it is not a fixed ranking for every workload.

#### 8. Sequential requests and request size

This run holds the request count at 100. Each larger request size therefore transfers more total data; it is not an equal-volume comparison.

| Request size | RAID 0 read / write | RAID 1 read / write | RAID 4 read / write | RAID 5 read / write |
| ---: | ---: | ---: | ---: | ---: |
| 4 KiB | 12.5 / 12.5 | 14.9 / 15.0 | 13.4 / 13.4 | 13.3 / 13.4 |
| 8 KiB | 15.0 / 15.0 | 19.9 / 20.0 | 16.7 / 16.7 | 16.7 / 16.7 |
| 12 KiB | 17.5 / 17.5 | 24.9 / 25.0 | 20.0 / 20.0 | 20.0 / 20.0 |
| 16 KiB | 20.0 / 20.0 | 29.9 / 30.0 | 23.4 / 23.4 | 23.3 / 23.4 |

For equal total data, another sequential trace writes 96 logical blocks (384 KiB) across four drives with a 4 KiB chunk. Changing request size changes the number of requests and how they align with stripes:

| Request size | Requests | RAID 4 writes: physical I/Os / ms | RAID 5 writes: physical I/Os / ms |
| ---: | ---: | ---: | ---: |
| 4 KiB | 96 | 384 / 13.2 | 384 / 13.2 |
| 8 KiB | 48 | 256 / 13.2 | 256 / 13.2 |
| 12 KiB | 32 | 128 / 13.2 | 128 / 13.2 |
| 16 KiB | 24 | 192 / 13.2 | 192 / 13.2 |

A 12 KiB request matches the three data blocks in a stripe, so each request can write a full stripe without reading old data/parity. A 16 KiB request starts a new stripe every four blocks; it often touches two stripes, so its final partial stripe needs parity I/O. In this model, the operation counts change while rounded completion time remains 13.2 ms because there is no fixed cost per request and the simplified disk schedule dominates. Do not infer that I/O count is unimportant on hardware.

**Transfer question.** With four drives and an 8 KiB chunk, how much data does one RAID 4/5 stripe hold before parity? Three drives carry data, so the stripe holds `3 × 8 = 24 KiB` of data plus 8 KiB of parity. An aligned sequential 24 KiB write can cover one full stripe; a 32 KiB write continues 8 KiB into the next stripe, where that final part needs its own parity update.

**Why is a 12 KiB request convenient for RAID 4/5 in the four-drive example?** It exactly matches the three data blocks in one stripe. The new data and parity can be written without reading old blocks.

**Does adding drives make the RAID 4 parity bottleneck disappear?** No. Data work is spread across more drives, but RAID 4 keeps parity on one fixed drive.

## Summary

- Usable capacity depends on RAID level, member count, and metadata.
- RAID 10 tolerance depends on which drives fail, not only their number.
- A parity write hole can occur when a crash interrupts data/parity updates.
- Cache protection, scrubbing, and rebuild policy matter.
- Redundancy does not replace application durability or backups.
- Evaluate RAID with the same trace and request size; one logical I/O can become several physical I/Os.

## Check your understanding

**Can RAID 5 survive failure of any two drives?** No. A standard layout usually tolerates one member failure.

**Can RAID 10 survive any two drive failures?** No. Losing both members of one mirror pair can lose the array.

**A RAID 4 array has `N = 8` drives, including one parity drive. For one data-block update, additive parity uses 8 I/Os while read-modify-write uses 4. Which uses fewer I/Os?** Read-modify-write. Additive parity reads the `N - 2 = 6` unchanged data blocks, then writes new data and parity, for 8 total; read-modify-write reads old data and parity, then writes new data and parity, for 4. This counts I/Os under the book's model; it does not account for different parallelism.

**Under the table's model, what throughput do eight RAID 5 drives achieve for many independent small random writes?** `(N/4) × R = 2R`, assuming enough requests to distribute work evenly. Each logical write still creates four physical I/Os; this value does not predict a real controller's performance.

**The 384 KiB trace has 128 I/Os with 12 KiB requests but 384 I/Os with 4 KiB requests, yet both take 13.2 ms. Does I/O count not matter?** No. The model has no fixed cost per command; time mostly comes from its simplified sequential-access schedule. On real devices, I/O count, queues, and controller costs can still change completion time.

**Does a controller acknowledging a write guarantee it is durable on media?** Check cache protection and flush semantics.

## Read next

Continue with [RAID rebuilds, scrubbing, and failure modes](/en/notes/operating-system/raid-rebuild-scrubbing-and-failure-modes/) for faults beyond the fail-stop model, then [crash consistency and journaling](/en/notes/operating-system/crash-consistency-and-journaling/) for incomplete filesystem updates.
