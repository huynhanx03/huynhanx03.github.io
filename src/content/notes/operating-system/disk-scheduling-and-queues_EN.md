---
title: "Disk scheduling: ordering requests and throughput limits"
category: "Operating System"
tags: ["storage", "disk scheduling", "io"]
description: "Compare FCFS, SSTF, and SCAN for HDDs, and see how queue depth changes latency."
sources:
  - title: "OSTEP, chapter 37: Hard Disk Drives"
    url: "https://pages.cs.wisc.edu/~remzi/OSTEP/file-disks.pdf"
  - title: "Iyer and Druschel, Anticipatory Scheduling, SOSP 2001"
    url: "https://sosp.org/2001/papers/iyer.pdf"
updated: 2026-10-29
translationKey: "operating-system/disk-scheduling-and-queues"
---

Several processes can issue block I/O at the same time. The block layer and device queue must choose which request reaches the device first. On an HDD, head position makes request order affect seek time; SSDs remove mechanical locality, but queueing and controller parallelism still matter.

## FCFS and SSTF

FCFS serves requests in arrival order. It is straightforward and fair, but can cause substantial seeking. Shortest Seek Time First chooses the request nearest the current head position; it reduces average seek time in a model, but distant requests may starve and the head's future position depends on disk behavior.

The OS often cannot see exact disk geometry or head position, so SSTF is commonly approximated by choosing the nearest block address. Block distance does not include rotational delay: a request with a shorter seek may still wait almost a full rotation for its sector. Shortest Positioning Time First (SPTF, also called SATF) accounts for seek and rotational delay. A drive knows its head position and layout better than the host and can often schedule more accurately itself.

**A caveat when reproducing the OSTEP simulator:** in `disk.py`, the `SSTF` policy first finds requests on the nearest track, then uses the positioning-time calculation to choose among that group. A trace from this simulator therefore may not match a pure SSTF implementation that minimizes seek time for each individual request.

### SSTF can leave a request waiting indefinitely

Suppose the head is at cylinder 50 and the queue contains requests for 8 and 51. SSTF chooses 51 because it is closer. Before each next choice, a new request arrives at the next cylinder: 52, then 53, then 54. The head keeps moving toward the new requests while the request for 8 stays queued. If nearby arrivals continue without stopping, the distant request can starve. This trace illustrates a condition that permits starvation; it is not inevitable for every workload.

### SSTF sees distance; SATF sees total positioning time

Figure 37.8 puts the head at sector 30 on an inner track, with requests at sector 16 on a middle track and sector 8 on an outer track. The request on the closer track does not necessarily finish sooner: after seeking, the drive must also wait for the requested sector to rotate into position.

The following numbers are invented for explanation; they are not measurements from the book. Suppose sector 16 needs a 1.2 ms seek followed by a 5 ms rotational wait, for 6.2 ms total. Sector 8 needs a 2.5 ms seek but only 0.4 ms of rotational wait, for 2.9 ms total. SSTF may choose sector 16 because its seek is shorter; SATF chooses sector 8 because its total positioning time is lower. A different rotational phase could reverse the result. Transfer time is omitted because both requests are assumed to have the same size.

## Trace the OSTEP disk model

The simulator example has three tracks with 12 sectors per track. Its default rotation is 1 degree per time unit, so each sector spans 30° and takes 30 units to transfer. Adjacent tracks are 40 distance units apart; `-S 1` means the head moves one distance unit per time unit. Initially, the head is on the outside track, halfway through sector 6. To evaluate SATF, the simulator predicts the rotation angle when the seek ends, then adds the rotational wait and transfer time.

| FIFO request | Seek | Rotational wait | Transfer | Request time |
| --- | ---: | ---: | ---: | ---: |
| Sector 10 | 0 | 105 | 30 | 135 |
| Sector 11 next | 0 | 0 | 30 | 30 |
| **Total for `10, 11`** | **0** | **105** | **60** | **165** |

Sector 11 follows sector 10, so it needs no additional seek or rotational wait; it only takes 30 units to transfer. For requests `10, 18`, sector 18 is on the middle track: sector 10 takes 135; sector 18 needs a 40-unit seek. With a zero-cost seek, rotation to the start of sector 18 would take 7 sectors × 30 = 210 units. The disk keeps rotating during the 40-unit seek, leaving `210 − 40 = 170` units of rotational wait. Request 18 takes `40 + 170 + 30 = 240`, and the trace totals 375. This is why we cannot add seek to a rotational delay calculated as though the disk had stopped during the seek.

### The three single-request homework cases

For one request, the head starts on the outer track with the platter at angle `0°`. In the default layout, block `b` is on track `floor(b/12)` and sector `b mod 12`; each sector spans `30°`. Seek time is `40 × number of tracks crossed`; the platter keeps rotating during a seek. The target sector's leading edge is at `(180° + 30° × sector − 15°) mod 360°`.

| Request | Track/sector | Seek | Rotational wait | Transfer | Total |
| ---: | --- | ---: | ---: | ---: | ---: |
| `0` | outer / 0 | 0 | 165 | 30 | 195 |
| `6` | outer / 6 | 0 | 345 | 30 | 375 |
| `30` | inner / 6 | 80 | 265 | 30 | 375 |

Blocks 6 and 30 both take 375 units for different reasons: block 6 needs no seek but waits almost a full revolution; block 30 needs a longer seek, which also lets the platter advance partway to its sector.

### Change seek speed and rotation speed

Keep requests `10,18`, FIFO, `R=1`, and the default layout, then change only seek speed `S`. A seek to the middle track takes `T_seek=40/S`. For request 18, when `T_seek≤210`, the disk rotates through the remaining angle during the seek: `T_rotation=210−T_seek`. Therefore seek plus rotational wait stays at 210; faster seeking does not necessarily shorten this trace. At `S=0.1`, the 400-unit seek passes the target sector, so the disk must rotate until its next appearance.

| Seek speed `S` | Seek to middle track | Sector 18 rotational wait | Transfer | Request 18 time | Total trace `10,18` |
| ---: | ---: | ---: | ---: | ---: | ---: |
| 1 | 40 | 170 | 30 | 240 | 375 |
| 2 | 20 | 190 | 30 | 240 | 375 |
| 4 | 10 | 200 | 30 | 240 | 375 |
| 8 | 5 | 205 | 30 | 240 | 375 |
| 10 | 4 | 206 | 30 | 240 | 375 |
| 40 | 1 | 209 | 30 | 240 | 375 |
| 0.1 | 400 | 170 | 30 | 600 | 735 |

Now keep `S=1` and change rotational speed `R`. Rotational wait and transfer time grow in proportion to `1/R`; seek remains 40. On this trace, both requests take `1/R` times as much rotation/transfer time as at `R=1`.

| Rotation speed `R` (degrees/unit) | Request 10: wait + transfer | Request 10 total | Request 18: seek + wait + transfer | Request 18 total | Trace total |
| ---: | ---: | ---: | ---: | ---: | ---: |
| 1 | `105 + 30` | 135 | `40 + 170 + 30` | 240 | 375 |
| 0.5 | `210 + 60` | 270 | `40 + 380 + 60` | 480 | 750 |
| 0.1 | `1050 + 300` | 1350 | `40 + 2060 + 300` | 2400 | 3750 |
| 0.01 | `10500 + 3000` | 13500 | `40 + 20960 + 3000` | 24000 | 37500 |

These results apply to this trace and layout. On another trace, changing `S` or `R` can also change SATF's order because the relative cost of seeking and rotating has changed.

### Changing rates for homework workloads 1–3

The tables below use FIFO, zero skew, and the block lists from the homework. Each cell in the seek-rate table is `seek / rotation / total`; transfer is unaffected by `S` and is 30 units for block 30, 90 for `7,30,8`, and 120 for `10,11,12,13`. The single requests `0` and `6` are on the starting track, so changing `S` does not change their times.

| Seek speed `S` | `30` | `7,30,8` | `10,11,12,13` (zero skew) |
| ---: | --- | --- | --- |
| 1 | 80 / 265 / 375 | 160 / 545 / 795 | 40 / 425 / 585 |
| 2 | 40 / 305 / 375 | 80 / 625 / 795 | 20 / 445 / 585 |
| 4 | 20 / 325 / 375 | 40 / 305 / 435 | 10 / 455 / 585 |
| 8 | 10 / 335 / 375 | 20 / 325 / 435 | 5 / 460 / 585 |
| 10 | 8 / 337 / 375 | 16 / 329 / 435 | 4 / 461 / 585 |
| 40 | 2 / 343 / 375 | 4 / 341 / 435 | 1 / 464 / 585 |
| 0.1 | 800 / 265 / 1095 | 1600 / 545 / 2235 | 400 / 425 / 945 |

Faster seeking reduces seek time, but the platter keeps rotating, so rotational delay often compensates. For `7,30,8`, changing `S` from 2 to 4 lowers the total from 795 to 435 because the head reaches the inner track at a different rotational phase; total time is not just seek distance divided by speed.

For homework question 3, seek speed remains `S=1`. Each cell is `seek / rotation / transfer = total`; `R=1` provides the default baseline.

| Request list | `R=1` | `R=0.5` | `R=0.1` | `R=0.01` |
| --- | --- | --- | --- | --- |
| `0` | 0 / 165 / 30 = 195 | 0 / 330 / 60 = 390 | 0 / 1650 / 300 = 1950 | 0 / 16500 / 3000 = 19500 |
| `6` | 0 / 345 / 30 = 375 | 0 / 690 / 60 = 750 | 0 / 3450 / 300 = 3750 | 0 / 34500 / 3000 = 37500 |
| `30` | 80 / 265 / 30 = 375 | 80 / 610 / 60 = 750 | 80 / 3370 / 300 = 3750 | 80 / 34420 / 3000 = 37500 |
| `7,30,8` | 160 / 545 / 90 = 795 | 160 / 1250 / 180 = 1590 | 160 / 3290 / 900 = 4350 | 160 / 34340 / 9000 = 43500 |
| `10,11,12,13` (zero skew) | 40 / 425 / 120 = 585 | 40 / 890 / 240 = 1170 | 40 / 4610 / 1200 = 5850 | 40 / 46460 / 12000 = 58500 |

As `R` decreases, each sector takes longer to transfer and the rotational waits grow; seek time stays fixed, but the platter advances less during a seek, so rotational delay does not scale by exactly the same factor. These tables are calculations from the simulator's angular model, not measurements of a physical drive.

### Homework trace `7,30,8`: SSTF and SATF can agree

In the default layout, blocks 7 and 8 are on the outer track; block 30 is on the inner track. With the head starting on the outer track, both SSTF and SATF choose 7, then 8, then 30. On this trace, the two policies happen to produce the same schedule:

| Policy and order | Request | Seek | Rotational wait | Transfer | Time |
| --- | ---: | ---: | ---: | ---: | ---: |
| FIFO: `7→30→8` | 7 | 0 | 15 | 30 | 45 |
|  | 30 | 80 | 220 | 30 | 330 |
|  | 8 | 80 | 310 | 30 | 420 |
| **FIFO total** |  | **160** | **545** | **90** | **795** |
| SSTF/SATF: `7→8→30` | 7 | 0 | 15 | 30 | 45 |
|  | 8 | 0 | 0 | 30 | 30 |
|  | 30 | 80 | 190 | 30 | 300 |
| **SSTF/SATF total** |  | **80** | **205** | **90** | **375** |

These values are calculated from `disk.py`'s formulas and defaults; they are not output from a simulator run. Both policies improve on FIFO for this trace, but this trace does not show that they are always equivalent.

### A trace where SATF beats the simulator's SSTF choice

Keep the same layout, zero skew, and initial angle, but issue blocks `[5,14]`. Block 5 is sector 5 on the outer track (starting at 315°); block 14 is the third sector on the middle track (starting at 225°). SSTF chooses block 5 because it is on the head's current track. SATF estimates `315 + 30 = 345` units for block 5 versus `40 + 185 + 30 = 255` for block 14, so it seeks farther first:

| Policy and order | Request | Seek | Rotational wait | Transfer | Time |
| --- | ---: | ---: | ---: | ---: | ---: |
| SSTF: `5→14` | 5 | 0 | 315 | 30 | 345 |
|  | 14 | 40 | 200 | 30 | 270 |
| **SSTF total** |  | **40** | **515** | **60** | **615** |
| SATF: `14→5` | 14 | 40 | 185 | 30 | 255 |
|  | 5 | 40 | 20 | 30 | 90 |
| **SATF total** |  | **80** | **205** | **60** | **345** |

SATF saves 270 time units on this trace because block 5 is ready soon after the head returns to the outer track. This shows when rotational phase changes the choice; it does not predict the same gain for every queue.

### SATF chooses the next best step, not the best complete schedule

A hand-derived trace under the same model shows the greedy limit. Assume the outer track starts at angle `0°`, skew is zero, all requests are already queued, a seek between tracks costs 40, rotation is 1° per time unit, and one sector takes 30 units to transfer. Block 0 is the first sector on the outer track, block 1 is the next sector, and block 14 is the third sector on the middle track. Their sector-start angles are 165°, 195°, and 225°:

| Schedule | Request | Seek | Rotational wait | Transfer | Request total |
| --- | ---: | ---: | ---: | ---: | ---: |
| Greedy SATF | 0 | 0 | 165 | 30 | 195 |
|  | 1 | 0 | 0 | 30 | 30 |
|  | 14 | 40 | 320 | 30 | 390 |
| **Greedy schedule `0→1→14`** |  | **40** | **485** | **90** | **615** |
| A schedule with the full trace known | 14 | 40 | 185 | 30 | 255 |
|  | 0 | 40 | 230 | 30 | 300 |
|  | 1 | 0 | 0 | 30 | 30 |
| **Schedule `14→0→1`** |  | **80** | **415** | **90** | **585** |

At first, SATF chooses request 0 because it finishes soonest. That choice leaves the rotational phase in a position where request 14 waits 320 units. The `14→0→1` schedule pays for another seek but finishes 30 units sooner. These are hand calculations from the simulator's prediction formula, not output from a simulator run; among the six fixed orders for this trace, `14→0→1` is fastest. The result depends on layout, rotational phase, seek rate, and having all requests queued.

### Track skew compensates for seek time

Consider the sequential requests `10,11,12,13` in the default layout. The outer track holds blocks `0–11`, and the middle track holds `12–23`; each sector spans `30°`. Reading blocks 10 and 11 takes `105 + 30 + 30 = 165` units. The head then seeks to the middle track, taking `40/S` units, while the platter keeps rotating.

Without skew, block 12 starts exactly where block 11 ends. By the time the head reaches the middle track, however, the platter has passed that boundary. Track skew shifts the sectors on the middle track by `k × 30°`, where `k` is `-o`.

| Seek speed `S` | Seek time | Rotation during seek (`R=1`) | Best skew `k` | Extra wait before block 12 | Total for `10,11,12,13` |
| ---: | ---: | ---: | ---: | ---: | ---: |
| 1 | 40 | 40° | 2 | 20 | 285 |
| 2 | 20 | 20° | 1 | 10 | 255 |
| 4 | 10 | 10° | 1 | 20 | 255 |

At `S=1`, with `k=1`, sector 12 passes before the seek finishes and the drive must wait almost a full revolution; `k=2` places it 20 units after the seek ends. Block 13 is adjacent, so it transfers immediately after block 12. At `S=2`, one skewed sector leaves a 10-unit wait; at `S=4`, one sector leaves a 20-unit wait. Totals include seek, rotational wait, and all four sector transfers.

In a uniform layout, the platter's angular advance during a seek is `α = R × d / S`, where `d` is the distance between tracks and `R` is rotational speed in degrees per unit time. If `α` is less than one revolution, the smallest skew that does not let the target pass before the seek ends is `k = ceil(α / θ)`, where `θ` is the sector angle on the destination track. For an arbitrary layout, let `φ_end` be the platter angle when the previous request finishes, `T_seek=d/S`, `φ₀` be the target sector's unshifted start angle, and `m` be the track's skew multiplier (the middle track uses `m=1` and the inner track uses `m=2` in this simulator). Choose the nonnegative integer `k` that minimizes:

`W(k) = ((φ₀ + m × k × θ − (φ_end + R × T_seek)) mod 360) / R`

This is the rotational wait after seeking; modulo handles a sector that has already passed or a seek that lasts beyond one revolution. This is a model parameter, not a fixed rule for every drive.

### Zoning changes per-track capacity and bandwidth

With `-z 10,20,30`, each sector occupies `10°`, `20°`, and `30°` on the outer, middle, and inner tracks. Since one revolution is `360°`, the tracks contain `36`, `18`, and `12` sectors. At the default rotational speed `R=1°/time unit`, one sector takes `θ/R` time to transfer; sequential bandwidth is the number of sectors per revolution divided by the time for one revolution:

| Track | Angle per sector `θ` | Sectors per revolution `360/θ` | Revolution time | Sequential bandwidth |
| --- | ---: | ---: | ---: | ---: |
| Outer | 10° | 36 | 360 | 0.1 sector/time unit |
| Middle | 20° | 18 | 360 | 0.05 sector/time unit |
| Inner | 30° | 12 | 360 | 0.0333 sector/time unit |

The outer track has three times the sector bandwidth of the inner track because it transfers one sector in 10 rather than 30 units. To compare bytes per second, assume equal sector sizes; under that assumption the same ratios apply to byte bandwidth in this model.

There is an important detail when using the homework's random-request command. In the checked `disk.py` source, this layout numbers the outer track `0–35`, the middle track `36–53`, and the inner track `54–65`, but assigns `maxBlock` the value `54`. Since `-A 5,-1,0` generates blocks from `0` through `53`, that example does not generate requests on the inner track. To let a random sample include all three tracks, use the exclusive upper bound `-A 5,66,0`. This describes the checked source version; the bandwidth calculations above do not depend on request generation.

**Try it:** if rotational speed rises from `1` to `2°/time unit`, how does sector bandwidth change? A sector passes under the head in half the time, so all three tracks double their bandwidth to `0.2`, `0.1`, and `0.0667` sectors/time unit. The number of sectors per revolution stays the same.

## SCAN/elevator

SCAN moves the head in one direction, servicing requests along the way, then reverses like an elevator. C-SCAN services requests in one direction, then returns to the beginning without servicing requests on the way back; this makes service opportunities more even between inner and outer regions. F-SCAN freezes the request set for one sweep; new arrivals wait in the next queue rather than joining the sweep already in progress. These variants limit SSTF starvation but still do not model rotational delay precisely.

### Follow one sweep as a new request arrives

Number tracks from `0` on the outer edge to `10` on the inner edge. The head is at track `2` and moving inward; an older request is at track `8`. After the head has passed track `6`, a new request arrives for track `4`:

| Policy | Next part of the path | When request `4` is considered |
| --- | --- | --- |
| SCAN | Continue to request `8` and the inner edge `10`, then reverse | Track `4` is behind the head in this sweep, so it waits for the return pass. |
| F-SCAN | Finish the request set frozen for this sweep | Request `4` is in the next queue; other arrivals cannot keep joining the set being served. |
| C-SCAN | Serve in the `0→10` direction, then return to `0` without service | The next service pass starts at the outer edge and reaches track `4` on its way inward. |

On a repeated path, SCAN passes the middle in both directions (`0→10→0`), while C-SCAN serves only on the `0→10` pass and then resets the head. This is why SCAN may visit middle regions more often than either edge, while C-SCAN makes service intervals more even by position in this model. It explains the policy's geometry; it does not guarantee equal latency for every request distribution or seek-time function.

A scheduler can merge adjacent requests into a larger one to reduce overhead. A **work-conserving** scheduler dispatches a request as soon as the device is ready and work is waiting. In contrast, a scheduler may deliberately hold requests for a short time to let more information arrive. This is **non-work-conserving** scheduling: the device may sit idle even though its queue already contains a request.

### When “idle” is only a pause between two reads

A synchronous application often submits a request, waits for it to finish, computes briefly, and only then submits its next request. At the instant the first request completes, the scheduler cannot yet see that application's next request. If another application has a request for a distant block, a work-conserving scheduler dispatches it immediately; when the first application's sequential request arrives moments later, the head may have to move back. Iyer and Druschel call this mistaken conclusion **deceptive idleness**: an application appears to have no more work because it has not yet submitted the next request, even though that request is about to arrive. The effect requires competing I/O-intensive processes, non-preemptible disk requests, and a scheduler that dispatches waiting work immediately.

Assume blocks `40` and `41` are adjacent while B's request is at block `900`. The block numbers show relative positions; this table is not a measurement of a real drive:

| Point | State | Work-conserving | Anticipatory |
| --- | --- | --- | --- |
| A's request for block `40` just completed | A computes briefly; B is waiting for block `900` | Dispatch block `900` immediately | Wait for A for at most a predicted interval `τ` |
| A submits block `41` before `τ` | A's next request is now visible | Request `900` may already be in progress and cannot be preempted; `41` waits and may require a seek back | Serve `41` next while still near block `40`, then consider B |
| `τ` expires before A submits another request | No new sequential request from A has arrived | Continue the current policy | End the wait and dispatch B's request |

The wait can leave the disk idle briefly, but if A's next request arrives in time, it may avoid leaving the adjacent region and seeking back. One short wait can therefore reduce total service time compared with always dispatching immediately. The cost is delay to B; if A does not submit before `τ`, the wait only adds latency. The interval must balance the probability of a follow-up request against the cost of idling the device. The original paper describes scheduler-dependent adaptive waiting, not one value that works for every workload. See [OSTEP §37.5](https://pages.cs.wisc.edu/~remzi/OSTEP/file-disks.pdf) and the original [Iyer and Druschel SOSP 2001 paper](https://sosp.org/2001/papers/iyer.pdf), which implemented and evaluated the idea in the FreeBSD context of that time. This is a historical HDD/synchronous-I/O design principle, not a claim that Linux or current SSD/NVMe devices use the same policy by default.

**Check your understanding:** why might a scheduler leave the disk briefly idle while B already has a waiting request? **Answer:** It is allowing time to see whether A will submit its sequential follow-up after a short compute gap. If A submits before `τ`, serving it first may avoid seeking away and back; otherwise, the scheduler dispatches B when the wait ends. This trades locality against B's latency; it is not a rule to wait in every situation.

### The OS and controller both schedule, but see different queues

In the older model described by the book, the OS holds pending requests, sends one request to the drive, and waits for it to complete before choosing the next. With only one request in flight at a time, the device has little opportunity to reorder work.

When a drive can accept multiple outstanding requests, the OS can choose a group of candidates it considers reasonable and send them to the controller together. The number 16 in the book is an example group size, not a fixed limit. The OS usually sees logical blocks but not the exact head position or current rotational phase. The controller knows more of this internal state, so it can choose a better service order by positioning time **among requests it has received**. Thus, the OS's submission order need not be the order in which the drive completes requests; a request still in the OS queue is not available to the controller.

Before reordering, a scheduler may merge adjacent requests to reduce the number of separate I/Os. For example, a queue `[read 33], [read 8], [read 34]` can become two candidates `[read 33–34], [read 8]`. The scheduler can optimize the order between those merged candidates; the controller can only schedule the work the OS has sent. Without the head position and request timing, we cannot determine which candidate will run first in this example.

This is the division of work OSTEP uses to explain multiple outstanding requests, not a claim that every current device uses the same policy or queue limit. More candidates give the controller more opportunity to reorder work and use the hardware; in exchange, a request may spend longer waiting before service.

**Check your understanding:** the OS submits request `A` before `B`, but the controller completes `B` first. Can we conclude that the device violated I/O ordering? **Answer:** not from submission order alone. If both are independent requests waiting together, the controller may serve `B` first based on its internal state. To require an order, the submitting layer needs an ordering contract; if it also needs data to survive a power failure, it needs a suitable durability mechanism as well. Call order by itself does not prove completion order.

SATF looks ahead within a limited **request window**. In the OSTEP simulator, `-w N` limits each choice to the first N waiting requests; it does not wait to collect N requests. With `-w 1`, there is only one candidate, so the policy cannot change arrival order. A larger window can choose a better position but increases the number of candidates evaluated and may leave requests outside the window waiting longer.

`BSATF -w N` divides the queue into groups of N requests: it chooses a useful order inside the current group, then opens the next group after the current one completes. This prevents newer requests from continuously overtaking an older request in a previous group. It does not guarantee a deadline or maximum latency: a request can still wait for earlier requests in its group, and individual service times vary. SATF and BSATF are greedy heuristics; choosing the best next request does not guarantee the shortest total schedule.

We can construct a workload that keeps delaying one particular SATF request. Keep the default layout and place blocks 30 and 0 in the initial queue; then append late requests `1,2,…,11,0` using `-l`, repeating that sequence many times. Block 30 is on the inner track; blocks 0–11 are consecutive sectors on the outer track.

With `SATF` and a large enough window, the first choice is block 0: it takes 195 units, while moving to block 30 is estimated at 375. After block 0, late request 1 has been added. The next sector, block 1, is ready immediately and takes 30 units; the same is true for the next outer-track sectors. The simulator adds another late request each time it dispatches one. Because the stream continues in sector order, the nearby request is ready after 30 units while block 30 requires a seek and rotational wait. A finite list can make block 30 wait a long time; an infinite stream with the same pattern could make it wait indefinitely.

With `BSATF -w 2`, the first window is `[30,0]`. It chooses 0 first, but then must serve 30 before opening the `[1,2]` group, even though request 1 could be read immediately. BSATF therefore bounds how far newer requests can overtake an older request in arrival order, at the cost of extra waiting and possibly more seeking than SATF. This is a request-selection trace derived from the source and layout model, not simulator output; a larger group can reduce some track changes but lets old requests wait longer.

### Homework: how large should the SATF window be?

Question 8 asks us to run 1,000 random requests with SATF, vary `-w` from 1 through 1,000, and graph total time. I ran the checked upstream `disk.py` for seeds 1, 2, and 3 at windows `1, 2, 4, 8, 16, 32, 64, 128, 256, 512, 1000`, using `-a -1 -A 1000,-1,0 -p SATF -w N -c -s SEED`; each table value is the mean total time across those three runs. Here, `N` is the window in the table and `SEED` is 1, 2, or 3.

![Mean simulator time as the SATF request window grows](/images/notes/operating-system/disk-window-performance-en.svg)

| Window `-w` | Book command: mean time | All-track sensitivity run: mean time |
| ---: | ---: | ---: |
| 1 | 224,075 | 237,385 |
| 2 | 148,395 | 166,315 |
| 4 | 101,855 | 118,125 |
| 8 | 70,675 | 83,685 |
| 16 | 52,655 | 62,815 |
| 32 | 43,415 | 50,005 |
| 64 | 38,285 | 42,125 |
| 128 | 36,515 | 39,755 |
| 256 | 36,365 | 38,575 |
| 512 | 36,245 | 38,475 |
| 1,000 | 36,245 | 38,355 |

For the book command, a window of 128 is within 0.75% of the measured 1,000-request window; 256 is within 0.34%. Windows 512 and 1,000 tie in these three seeds. The all-track run approaches its own 1,000-request result more slowly: 256 is about 0.57% higher and 512 about 0.31% higher. These are observations from three random seeds, not a universal threshold or a proof that any smaller window is sufficient for another workload.

The checked `disk.py` has a range bug relevant to this experiment: the default layout has 36 blocks, but its random generator's default upper bound is 24, so the book command samples only block IDs 0–23 and never reaches the inner track. The second column of the graph is a sensitivity check using `-A 1000,36,0` so all three tracks can appear. It changes the workload distribution, so compare each curve to its own full-window result rather than comparing their absolute times as if they were the same workload.

At `-w 1`, FIFO, SSTF, SATF, and BSATF all have only one eligible request at each decision; for a fixed arrival trace, the policy name therefore cannot change the order. In the checked simulator this was confirmed for the seed-1 command. A larger window lets SATF reorder more waiting requests, which helps this workload sharply at first and then gives diminishing returns. The result still depends on which blocks arrive, their rotational phase, and the simulator's model.

## Exercise: measure service order

Keep one request trace and calculate seek, rotational delay, and transfer time separately. Change seek rate and rotation speed to see which cost dominates. Compare FCFS, SSTF, and SATF on the same trace, especially when a nearby request's sector has not rotated into place. Test consecutive requests across track boundaries and add track skew to avoid nearly a full rotation after a seek. In a multi-zone model, calculate sectors per unit time for each zone because outer tracks may hold more sectors than inner tracks.

Then vary how many requests the scheduler can see, create a trace that repeatedly postpones a distant request, and compare SATF with bounded SATF for throughput and waiting time. Finally, find a trace where the locally best greedy choice makes the overall schedule slower than another choice. These experiments show how position information, window size, rotation delay, and fairness affect decisions. Results hold only under the model's assumptions; real drives add firmware, cache, geometry, and queues.

## Queue depth and latency

A deep queue gives the controller more choices and opportunities for parallelism, which can raise throughput. But requests wait longer in the queue and tail latency can rise. NVMe has multiple queues and CPU affinity; SATA/SCSI stacks and controllers behave differently.

## Summary

- Disk schedulers balance locality, fairness, and throughput.
- SSTF reduces seek in a model but can starve distant requests.
- SCAN/elevator serves in a direction and reduces head movement.
- A deeper queue can raise throughput while worsening latency.
- Policy depends on HDD/SSD, controller, and kernel.

## Check your understanding

**Is SSTF always the fairest?** No. Distant requests can wait a long time.

**Does a request on the nearer cylinder always finish first?** No. If it must wait almost a full revolution, SATF may choose a farther request whose sector is ready sooner.

**Is maximum queue depth always fastest?** No. Latency and contention can increase.

**Do SSDs need no queue scheduling?** Queues and parallelism still need management, even without mechanical seeking.

## Read next

RAID combines devices and adds tradeoffs around parity, redundancy, and rebuilds.

## Sources checked

OSTEP, Chapter 37, *Hard Disk Drives*, PDF pages 423–436 and homework pages 438–439. Simulator defaults and policy selection were compared with the [official `file-disks` simulator README](https://github.com/remzi-arpacidusseau/ostep-homework/blob/master/file-disks/README.md) and [`disk.py` source](https://github.com/remzi-arpacidusseau/ostep-homework/blob/master/file-disks/disk.py). The Q1–Q7 arithmetic and Q9–Q10 traces are source-derived calculations; the Q8 window-size totals are actual runs of the checked simulator for seeds 1–3. Simulator output is not evidence about real-drive performance.
