---
title: "Disks, SSDs, and storage latency"
category: "Operating System"
tags: ["storage", "disk", "ssd", "io"]
description: "Compare HDD and SSD behavior, estimate access time, and understand why random I/O differs from sequential I/O."
updated: 2026-10-29
translationKey: "operating-system/disks-and-storage-latency"
---

A CPU can execute billions of cycles in the time a storage device takes to find one block. Device characteristics shape how the OS schedules I/O, caches data, and reports latency to applications.

## HDDs: mechanical position dominates latency

A rotating hard drive must move its read head to the right track and wait for the sector to rotate into place. Time includes seek, rotational latency, and data transfer. Scattered random requests often require many movements; sequential requests take advantage of the current position and transfer many blocks continuously.

## From disk surfaces to sectors

An HDD stores bits by changing magnetism on circular surfaces. Each physical disk, or *platter*, has two sides; each side is a *surface*. A motor rotates the platters around the *spindle* at a nearly fixed rate, commonly stated in revolutions per minute (RPM).

A read/write *head* senses or changes magnetism on one surface. Each surface has a head; the heads are attached to an *arm* that moves inward or outward to select a radial position. On each surface, data is arranged in concentric circles called *tracks*; each track is divided into *sectors*.

| Component | What it helps us understand |
| --- | --- |
| Platter and surface | Where magnetic data is stored; one platter has two sides. |
| Spindle and motor | Rotate the platters; rotation speed determines how long a sector takes to arrive. |
| Head and arm | A head reads/writes one surface; the arm moves radially to bring it to another track. |
| Track and sector | A track is a circular data path; sectors are smaller regions along it. |

OSTEP's one-track, 12-sector figure isolates rotational delay: even when the head is already on the right track, it must wait for the target sector to pass underneath. The later three-track figure adds arm movement so we can see seek and rotation overlap. This is a teaching model, not a physical map of a current drive: real drives have many more platters/tracks, and firmware/controllers map logical blocks to physical locations.

## A disk exposes a sequence of blocks

The OS commonly accesses a drive through addressed logical blocks and requests one or more blocks at a time. A filesystem need not directly control physical tracks or heads; firmware/controller handles physical placement. Logical/physical sector sizes and write guarantees depend on the device. OSTEP gives a 512-byte-sector interface example and says a single-sector write is guaranteed atomic; treat that as the book's context, not as a default promise for every device today.

### Atomicity and durability answer different questions

**Atomicity** asks whether an interrupted update leaves the complete old value, the complete new value, or a mixture. **Durability** asks whether acknowledged data survives power loss. A drive may accept a write into volatile cache without making it durable; conversely, flushing data to a device does not by itself make a multi-block update atomic. “Untorn” and “durable” are separate guarantees.

Linux has an optional `RWF_ATOMIC` interface for `pwritev2()` to request torn-write protection for the exact data range being written; the flag has been available since Linux 6.11. Its conditions are specific: direct I/O is required, the offset and size must meet filesystem/device alignment and limits, and the minimum/maximum atomic write sizes can be queried with `statx()` when the stack reports support. Synchronous completion that pushes data to the device requires `O_SYNC`/`O_DSYNC` semantics or the equivalent synchronization flag. `fsync()` also establishes a synchronization boundary for file state, but does not turn an arbitrary multi-block write into an atomic write. The ext4 documentation records single-filesystem-block atomic writes since Linux 6.13; multi-block atomic writes require `bigalloc`. ext4 still requires extents, direct I/O, and device atomic-write support. See the [ext4 atomic-write documentation](https://docs.kernel.org/filesystems/ext4/atomic_writes.html), [`pwritev2(2)`](https://man7.org/linux/man-pages/man2/pwritev2.2.html), [`statx(2)`](https://man7.org/linux/man-pages/man2/statx.2.html), and [`fsync(2)`](https://man7.org/linux/man-pages/man2/fsync.2.html) for their exact conditions; these claims do not apply to every filesystem or drive.

**Check your understanding:** a successful 4 KiB `pwritev2(..., RWF_ATOMIC)` runs on a stack that truly supports it, but the application did not request synchronization and power fails immediately afterward. What can you conclude? **Answer:** with the required alignment and support, the written range avoids a torn mixture of old and new data; you still cannot conclude that the new 4 KiB is durable if it remained in volatile cache. Atomicity does not imply durability.

See [Crash consistency and journaling](/en/notes/operating-system/crash-consistency-and-journaling/) for how filesystems keep multi-block updates consistent.

Physical-layout details explain optimizations in the classic HDD model. **Track skew** offsets the first sector of the next track so the head has time to move without missing it; **zone recording** places more sectors on outer tracks because their circumference is larger. These can improve sequential reads and regional throughput, but modern firmware/controllers hide most geometry from the OS; do not infer performance from LBA alone.

### Trace a read: seeking and rotation happen together

In a one-track model with 12 sectors, suppose the head is over sector `6`. Reading sector `0` requires about half a revolution; reading sector `5` may require almost a full revolution. This is rotational delay: the head is already on the right track but must wait for the target sector to rotate underneath it.

When the head must change tracks, the platter does not stop while the head seeks. In Figure 37.3, the head starts at sector `30` on the inner track and must read sector `11` on the outer track. During the arm movement, the platter rotates by about three sector positions. By the time the head settles on the outer track, sector `9` is about to pass; the drive only has to wait until sector `11` arrives, then it transfers the data. Thus, the rotational component in `T_seek + T_rotation + T_transfer` is the remaining wait after the head reaches the track; it is not automatically a whole extra revolution after seek.

A seek is not an instantaneous slide: the arm accelerates, coasts at speed, decelerates, and settles the head on the track. OSTEP gives `0.5–2 ms` for settling as an example from the drives discussed in the book; do not treat it as a constant for every HDD. Once the target sector passes under the head, the transfer reads or writes the data.

**Check your understanding:** if the target sector passes just before the head finishes settling, what may the drive have to do? **Answer:** Wait for the sector to come around again on the next revolution; rotational delay can then approach a full turn. The seek is complete, but data cannot transfer until the target sector reaches the head.

## Average seek distance under a random-position model

The rule of thumb that “average seek distance is about one-third of the full track range” starts with an assumption about **positions**, not elapsed time: the starting and destination tracks are selected independently and uniformly across the range. Number the tracks `0` through `N`. The full range is `N` tracks, and there are `(N+1)²` ordered start/destination pairs.

For a distance `d`, there are `N+1-d` starting positions in one direction and the same number in the other. The total distance across all pairs is therefore:

`2 × Σ[d × (N+1-d)]`, for `d = 1..N`.

Dividing by the number of pairs gives the exact discrete average:

`E[D] = 2 × Σ[d × (N+1-d)] / (N+1)² = N(N+2) / (3(N+1))`.

The book approximates this sum with an integral over a continuous range and obtains `N/3`. With many tracks, the exact discrete result is close to one-third of the full range. For 10 tracks numbered `0..9`, `N=9`: the exact value is `9×11/(3×10) = 3.3` tracks, while the continuous approximation gives `9/3 = 3` tracks.

This is still only the average distance between uniformly distributed position pairs. A sequential workload or requests clustered around a hot region has a different distribution. And because seek time includes acceleration, coasting, deceleration, and head settling, an average distance of one-third does **not** imply an average seek time of one-third the maximum seek time.

**Check your understanding:** if a disk has ten tracks numbered `0..9` and both ends of each request are uniformly distributed, why can we not conclude that average seek time is one-third of the longest seek time? **Answer:** the calculation concerns distance under a uniform-position assumption; time does not grow linearly with distance because the head must accelerate, decelerate, and settle.

## Calculate track skew and bandwidth by zone

In the OSTEP simulator, adjacent tracks are 40 distance units apart. If the head moves at `S` distance units per time unit, a one-track seek takes `40 / S`. If each sector spans `θ` degrees and the disk rotates at `R` degrees per time unit, transferring one sector takes `θ / R`. In a model with equal sector spacing on adjacent tracks, the minimum skew in sector slots is approximately:

`skew = ceil(T_seek / T_sector) = ceil((40 / S) / (θ / R))`

With defaults `S=1`, `R=1`, and `θ=30°`, a seek takes 40 units while one sector takes 30, so at least `ceil(40/30)=2` sectors of skew keep the next sector from rotating past during the track change. At `S=2`, the seek takes 20 units and the minimum skew becomes `ceil(20/30)=1`. This is the educational model's result; real drives also have head-settling time and their own firmware.

Zone recording changes the angle occupied by a sector across tracks. With simulator option `-z 10,20,30`, outer/middle/inner tracks use sectors spanning 10°, 20°, and 30°. At 1° per time unit:

| Track | Sectors per revolution `360° / θ` | Revolution time | Sector throughput |
| --- | ---: | ---: | ---: |
| Outer, `θ=10°` | 36 | 360 | `36/360 = 0.1` sector/unit |
| Middle, `θ=20°` | 18 | 360 | `18/360 = 0.05` sector/unit |
| Inner, `θ=30°` | 12 | 360 | `12/360 ≈ 0.033` sector/unit |

If every sector has the same capacity, the model's outer track transfers three times as many sectors per revolution as its inner track. Modern firmware hides most physical geometry; these simulator values explain the principle and do not predict the LBA throughput of a current drive.

Request time can be estimated as the sum of three parts: `T_io ≈ T_seek + T_rotation + T_transfer`. At rotational speed `RPM`, one revolution takes `60 / RPM` seconds; if a sector arrives randomly, average rotational delay is about half a revolution. For example, a 10,000 RPM drive takes about 6 ms per revolution, so average rotational latency is about 3 ms. Actual values depend on position, cache, and firmware mechanisms.

### Convert units before adding times

When a rate and data size use different units, write conversion factors so units that are not needed cancel out. For a drive spinning at `10,000 RPM`:

`1 revolution × (1 minute / 10,000 revolutions) × (60 seconds / 1 minute) × (1,000 ms / 1 second) = 6 ms/revolution`

Likewise, transferring `512 KiB` at `100 MiB/s` takes:

`512 KiB × (1 MiB / 1,024 KiB) × (1 second / 100 MiB) × (1,000 ms / 1 second) = 5 ms`

Revolutions, minutes, seconds, KiB, and MiB cancel in pairs; time remains. Before adding `T_seek + T_rotation + T_transfer`, convert all three to the same unit. Unit cancellation helps reveal a missing factor of `60`, `1,000`, or an accidental mix-up between `KiB` and `MiB`.

**Check your understanding:** how long does it take to transfer `256 KiB` at `64 MiB/s`? **Answer:** `256/1,024 MiB ÷ 64 MiB/s = 1/256 s ≈ 3.91 ms`. MiB cancels, leaving seconds; multiply by `1,000` to convert to milliseconds.

## Work through two drives from the book

OSTEP's HDD chapter uses two historical drives to illustrate the mechanics: the Cheetah 15K.5 spins at 15,000 RPM, with 4 ms average seek and 125 MB/s maximum transfer; the Barracuda spins at 7,200 RPM, with 9 ms average seek and 105 MB/s maximum transfer. These are historical teaching figures, not benchmarks for current drives.

### One random 4 KiB read

For the Cheetah, one revolution takes `60 / 15,000 = 4 ms`, so average rotational delay is 2 ms. Transferring the data takes only `4 KiB / 125 MB/s ≈ 0.033 ms`. Total access time is about `4 + 2 + 0.033 = 6.03 ms`. Effective throughput is roughly `4 KiB / 6.03 ms ≈ 0.68 MB/s` (about `0.65 MiB/s`).

For the Barracuda, one revolution takes about `8.33 ms`, so average rotational delay is about `4.17 ms`; transferring 4 KiB takes about `0.039 ms`. Total time is roughly `9 + 4.17 + 0.039 = 13.21 ms`, or about `0.31 MB/s` effective throughput. For a small random request, seek and rotational delay cost much more than transferring the data.

### A sequential 100 MB read

If we count only transfer at the table's maximum rates, the Cheetah needs `100 MB / 125 MB/s = 0.8 s`, while the Barracuda needs `100 MB / 105 MB/s ≈ 0.952 s`. This is an idealized estimate: it excludes the starting position, firmware, contention, and whether MB is interpreted as decimal or binary. For a large sequential region, a few milliseconds of initial positioning are small beside nearly a second of transfer; for a 4 KiB request, the opposite is true.

**A source-text warning:** one sentence in the chapter assigns 800 ms to the Barracuda and 950 ms to the Cheetah, but the specifications table and Figure 37.6 give the Cheetah 125 MB/s and the Barracuda 105 MB/s. Recomputing `100 MB / rate` shows that the two labels in that sentence are reversed: 800 ms belongs to the Cheetah, and about 952 ms to the Barracuda. Use the specifications and the calculation to check the sentence instead of memorizing its swapped labels.

Because seek and rotational delays have a large fixed cost, a small random request may be much slower than a sequential transfer of the same amount of data. When possible, combine adjacent blocks into a larger request and access them sequentially so seek/rotation cost is shared across more bytes.

An I/O scheduler can reorder requests to reduce head movement, but fairness and latency also matter. A very long queue may keep the device busy while making each individual request wait longer.

## SSDs: no mechanical head, but still limited

Flash SSDs read pages and erase erase-blocks; a controller manages mapping, wear leveling, garbage collection, and error correction. Random reads are usually better than on HDDs, but latency still depends on workload and device state. Sustained writes can be affected by garbage collection, cache, and free capacity.

### Trace a write: why can an SSD write more than the application's data?

The OS sends a logical block address (LBA); it does not directly choose a NAND cell. The controller uses a **Flash Translation Layer (FTL)** to map LBAs to physical locations. In a common NAND model, data is programmed into a free page, but an erase block must be erased before its pages can be reused. Overwriting an LBA is therefore often handled by writing the new data to another page and updating the mapping; the old page becomes invalid.

Use a deliberately small example to expose the cost. Suppose an erase block has four pages, each holding one data unit; to keep the count simple, one host write is also exactly one NAND page. Block `X` initially contains `A`, `B`, `C`, and `D`. An application overwrites `B` with `B′`:

1. The controller writes `B′` to a free page elsewhere, then changes the mapping for `B` to the new page.
2. The old `B` page in `X` is no longer mapped; `A`, `C`, and `D` are still live.
3. When more free space is needed, garbage collection selects `X`, copies `A`, `C`, and `D` to other pages, and only then erases all of `X`.

In this simplified trace, one host page write leads to one new page program for `B′` and three more programs to relocate live data. Counting programmed pages, that is four NAND page programs for one host page written. The ratio of data programmed in NAND to data requested by the host is called **write amplification**; here it is 4 under the equal-page-size assumption. It is not a fixed SSD ratio: real values depend on the mapping scheme, how many pages remain live, spare capacity, workload, and controller policy. Some NAND may be held as spare capacity outside the host-visible LBA range. More free pages give the controller room to place moved data and collect blocks, in exchange for capacity not exposed to the host. Garbage collection also needs free pages in which to relocate data; when free space is low or many pages must be moved, the device can do extra work and write latency can rise.

A filesystem can send **discard/TRIM** to report that a range of LBAs has been freed. That information helps the controller know that old data need not be preserved during collection. Discard does not mean the pages are erased immediately when the command runs, and it does not by itself guarantee secure erasure of every physical copy. `fstrim` sends ranges that the filesystem reports as free down through the block layer; a device or lower storage layer may not support discard.

**Check your understanding:** if `A`, `B`, `C`, and `D` in the victim block are all still mapped, what must the controller do before erasing the block, and how many net free pages does that operation create by itself? **Answer:** it must relocate all four live pages and then erase the block. The four erased pages are offset by the four pages consumed for relocation, so this operation creates no net free pages in the model; it is useful only along with pages that were already invalid or for another relocation reason.

Do not assume SSD latency is zero or all I/O behaves the same. Queue depth, request size, durability flushes, thermal throttling, and the controller all matter.

## IOPS, bandwidth, and latency

- **Bandwidth:** bytes transferred per unit time.
- **IOPS:** I/O operations per second.
- **Latency:** time for one request to complete.

Large sequential requests may increase bandwidth while producing fewer IOPS; small random requests may care more about IOPS and latency. Increasing queue depth can improve throughput while worsening tail latency. Benchmarks need the right block size, read/write mix, queue depth, and cache conditions.

## Cache and write durability

The page cache can return data quickly without touching the device. Writes are often buffered and flushed later; if an application needs durability, it must use suitable synchronization APIs and the filesystem/device must honor the contract. A successful write call does not by itself mean data survives a power failure.

### A drive's cache is different from the OS page cache

There are at least two cache layers to distinguish. The **page cache** lives in RAM and is managed by the OS; it stores file pages so a later read may not need to send a request to the device. A **device cache** lives inside a drive or SSD controller, below the block interface; it holds data the device has recently read or accepted so it can serve a later request. A file read may hit the page cache and never reach the drive, or miss the page cache but still be served by the device cache. OS read-ahead and firmware read-ahead are decisions made at different layers. See [page cache, buffered I/O, and direct I/O](../page-cache-buffered-direct-io/) for more about the OS-managed layer.

In the Chapter 37 HDD model, the drive cache is also called a **track buffer**. After reading one sector, the drive may read ahead the remaining sectors on that track. If the next request needs a sector already fetched, the drive can return it from internal memory instead of waiting for it to rotate under the head again. This is the mechanism illustrated by the book, not a guarantee that every modern HDD or SSD reads an entire track; real firmware may use different caches and policies.

### Write-through and write-back change what “complete” means

In a simplified model, **write-through** reports completion only after data has reached non-volatile storage. **Write-back** may report completion as soon as data has been copied into the device cache, then write it to non-volatile storage later. If that cache is volatile, the completion report means the device accepted the data; it does not prove the data is durable. This can reduce wait time, but the filesystem must control write order and the points at which data becomes durable.

Suppose a filesystem creates data block `D`, then updates metadata `P` to point to it. The intended order is for the new contents of `D` to become durable before `P` publishes them:

1. The OS submits write `D`; the device accepts it into volatile cache and reports completion.
2. The OS submits write `P`. Without a suitable ordering/durability boundary, the device may make `P` durable before `D`.
3. Power loss discards volatile cache contents for `D`. After reboot, the filesystem may find `P` pointing to a block without the new data.

This is an illustrative risk trace. It assumes a volatile device cache, no power-loss protection, and no successful ordering/durability mechanism; it does not claim every device will reorder writes. Linux provides block-layer boundaries: `REQ_PREFLUSH` asks that previously completed writes reach non-volatile storage before the dependent write starts; `REQ_FUA` reports a write complete only after that request's data has been committed to non-volatile storage. The filesystem and device must propagate and honor these requests; applications still need synchronization APIs that match the filesystem contract. A successful `write()` call by itself does not replace these steps.

**Check your understanding:** the device reports write `D` complete in write-back mode. Can you conclude that `D` survived a power failure? **No**, if completion only means the data entered a volatile cache. Distinguish I/O completion from the point at which data becomes durable.

## Summary

- HDDs pay seek and rotational latency; sequential I/O reduces movement.
- HDD I/O time can be estimated as seek + rotational delay + transfer; random I/O is often dominated by the first two.
- The same drive can show hundreds-fold differences between small random reads and large sequential reads; account for seek/rotation per request.
- Combining adjacent blocks improves efficiency; write-back caching can affect durability.
- SSDs remove mechanical motion, but NAND is programmed by page and erased by block. The FTL may need to relocate live pages, so write amplification, free capacity, and discard affect latency.
- IOPS, bandwidth, and latency measure different properties.
- Queue depth can improve throughput while increasing tail latency.
- The OS page cache and device cache are separate layers; a volatile write-back cache can acknowledge a write before its data is durable.

## Check your understanding

**Does an SSD make random I/O infinitely fast?** No. Controller and flash still have latency and limits.

**Does high IOPS prove each request has low latency?** No. Throughput and latency are different metrics.

**Does a 125 MB/s rating mean a random 4 KiB request also runs near 125 MB/s?** No. In the Cheetah example, positioning takes about 6 ms while transferring 4 KiB takes only about 0.033 ms.

**Does a successful `write()` always guarantee survival through power loss?** Not necessarily; suitable durability semantics are required.

## Read next

When multiple disks are combined for performance and fault tolerance, the topic is RAID.

## Sources checked

OSTEP, Chapter 37, *Hard Disk Drives*, PDF pages 423–436 (interface and atomic-sector discussion: printed page 1, PDF page 423; device-cache discussion: printed page 5, PDF page 427); Chapter 37 homework, PDF pages 438–439. Simulator assumptions, defaults, and per-request calculations were compared with the [official `file-disks` simulator README](https://github.com/remzi-arpacidusseau/ostep-homework/blob/master/file-disks/README.md) and [`disk.py` source](https://github.com/remzi-arpacidusseau/ostep-homework/blob/master/file-disks/disk.py). Linux flush/FUA behavior was checked against the kernel documentation on [explicit volatile write-back cache control](https://docs.kernel.org/block/writeback_cache_control.html). The SSD mechanism is a simplified NAND/FTL model checked against Micron's [client-versus-enterprise SSD technical brief](https://assets.micron.com/adobe/assets/urn:aaid:aem:85722ead-fadb-402f-b30b-4bcaf736ad10/original/as/client-vs-enterprise-performance-use-cases-tech-brief.pdf) and NVM Express's explanation of [FTL, write amplification, and over-provisioning](https://nvmexpress.org/new-nvmetm-specification-defines-zoned-namespaces-zns-as-go-to-industry-technology/). Linux discard claims were checked against [`fstrim(8)`](https://man7.org/linux/man-pages/man8/fstrim.8.html) and [`blkdiscard(8)`](https://man7.org/linux/man-pages/man8/blkdiscard.8.html). Atomic-write and durability claims were checked against [kernel ext4 documentation](https://docs.kernel.org/filesystems/ext4/atomic_writes.html), [`pwritev2(2)`](https://man7.org/linux/man-pages/man2/pwritev2.2.html), [`statx(2)`](https://man7.org/linux/man-pages/man2/statx.2.html), and [`fsync(2)`](https://man7.org/linux/man-pages/man2/fsync.2.html). Hardware mapping, page sizes, garbage-collection policy, and discard behavior vary by device; the four-page trace is illustrative, not a product benchmark. The HDD calculations describe the OSTEP simulator, not a benchmark of modern drives.
