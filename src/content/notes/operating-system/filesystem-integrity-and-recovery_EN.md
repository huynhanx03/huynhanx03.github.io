---
title: "Filesystem integrity: checksums, partial failures, and recovery"
category: "Operating System"
tags: ["filesystem", "integrity", "recovery", "storage"]
description: "Classify storage failures, follow a checksum from write to read, and see when redundancy and scrubbing can recover data."
updated: 2026-10-29
translationKey: "operating-system/filesystem-integrity-and-recovery"
---

A storage device does not have only two states: completely healthy or completely failed. It may read most data but fail on one sector; it may also return incorrect data without reporting an error. When wrong data is returned as if it were normal, an application cannot know unless the storage system checks it.

Data protection therefore asks three separate questions: is the filesystem structure consistent, do the bytes read match the contents that were written, and will an acknowledged change survive power loss? **fsck**, checksums, journaling, and backups solve different parts of this problem.

## Two failure types on a device that still works

A simple RAID model often assumes a disk is either operating or has failed completely (*fail-stop*). Real systems also see partial failures:

| Failure | What happens on read? | What the system typically sees |
| --- | --- | --- |
| Latent sector error (LSE) | A block cannot be read | The device returns a read error; the failure is detected |
| Silent corruption | The block is readable but contains wrong data | No read error; the mismatch appears only if content is checked |
| Misdirected write | Data is written to the wrong address or device | The target block may be readable, but it is not the requested block |
| Lost write | The device reports completion while the old contents remain | A read returns old data; the old checksum beside it can still match |

Chapter 44 cites a historical study of more than 1.5 million drives over about three years. In its two price classes, the fraction of drives with at least one LSE was 9.40% in the lower-cost class and 1.40% in the higher-cost class; the fraction with corruption was 0.50% and 0.05%. The study usually classified SATA drives as lower-cost and SCSI or Fibre Channel drives as higher-cost. These are results for the surveyed cohort, not current rates for every drive. The study also found that LSE counts increased with drive size and annual error rates tended to rise in a drive’s second year. Many affected drives had fewer than 50 errors, but a drive with an LSE was more likely to develop another; higher-cost drives with multiple LSEs were about as likely to develop additional ones as lower-cost drives. Corruption rates varied by model and age, had little relationship to workload or drive size, usually involved only a few corruptions per drive, and were only weakly correlated with LSEs. Both error types showed spatial and temporal locality; corruption was not independent within a disk or across disks in a RAID. Scrubbing found many LSEs in the study. A system should not calculate risk as though every block and every disk failed independently.

An LSE is easier to handle than silent corruption because the device explicitly says the block is unreadable. If a mirror has a readable copy, the system can try it; with parity, it may reconstruct the block if the remaining blocks can be read. But after a whole disk has failed, rebuild must read the other disks. One LSE in data needed for reconstruction can prevent rebuild if there is not enough remaining redundancy. Two parity sets, as in the RAID-DP idea in the book or RAID 6, tolerate more simultaneous failures; they still do not replace content checksums or backups.

## A checksum ties contents to a stored signature

A checksum is a short value computed from a region of data. When writing, the system stores the checksum with or near the data. On read, it computes the checksum again from the returned bytes and compares:

1. Read block D and its stored checksum C_s(D).
2. Compute a new checksum C_c(D) over the bytes just read.
3. If C_s(D) = C_c(D), the block passes this check.
4. If they differ, the data changed or was corrupted; the system needs to report an error or find another copy.

A matching checksum only means that this function did not detect a mismatch. It does not prove absolute correctness: different inputs can collide, and if data and checksum are both changed consistently, the comparison may not reveal it.

Checksum functions trade speed against error-detection strength:

| Function | Idea | Limitation or note |
| --- | --- | --- |
| XOR | XOR corresponding words across the block | Two changed bits in the same position can cancel |
| Modular sum | Add words and discard overflow | Fast, but can miss some changes such as shifts |
| Fletcher | Compute two running sums modulo 255 | The variant in the book detects all one-bit and two-bit errors and many burst errors; specify the variant when implementing it |
| CRC | Treat the bit string as a polynomial and take a remainder under an agreed polynomial | Common for detecting transmission/storage errors; still has collisions and is not authentication |

In the Fletcher variant described, for each byte dᵢ, update s₁ = (s₁ + dᵢ) mod 255, then s₂ = (s₂ + s₁) mod 255; the checksum is the pair (s₁, s₂). These running sums reflect both byte values and order. The short trace below starts with s₁ = s₂ = 0; it illustrates the update rule, not a filesystem-specific checksum format.

### Fletcher: same byte sum, different order

| Processed byte | Data `[1, 2, 3]`: s₁ | s₂ | Data `[3, 2, 1]`: s₁ | s₂ |
| --- | ---: | ---: | ---: | ---: |
| Initial | 0 | 0 | 0 | 0 |
| First byte | 1 | 1 | 3 | 3 |
| Second byte | 3 | 4 | 5 | 8 |
| Third byte | 6 | 10 | 6 | 14 |

Both sequences have the same byte sum and therefore the same `s₁ = 6`, but their `s₂` values differ because each byte contributes to the running sum for a different number of remaining steps. Fletcher detects this reordering example; it does not eliminate every collision. The book's example groups 16 bytes into four 32-bit words, XORs corresponding columns, and gets checksum `0x201b9403`. If two words each change a bit at the same position, that bit is XORed twice and cancels; the checksum does not change. XOR illustrates the idea, but is not sufficient general protection. Every finite checksum compresses a long input into a short value, so collisions cannot be eliminated.

## Where the checksum is stored matters

Two simple layouts are:

- A device may reserve 8 extra bytes for each 512-byte block, making a 520-byte sector that stores data and checksum together. An update can write the new checksum in the same operation.
- If the device only writes standard-sized sectors, the filesystem can pack many checksums into a separate sector, followed by their data blocks. Updating one block may require reading the checksum sector, then writing the checksum sector and the data: one read plus two writes in the book's example.

The second layout can work on ordinary devices but may add I/O. The first depends on device support. The design must account for the actual write unit, not only the checksum function's size.

A checksum should also be tied to the right block. If it includes the expected identity, such as device number and block address, then reading block 4 on disk 10 while its metadata says “disk 10, block 7” reveals a misdirected write. A content checksum alone is insufficient: valid contents from another block can have a valid checksum too.

A lost write needs different information. If the old data and old checksum both remain after the device reports success, they can still match and the physical address can still be correct. Two approaches from the book are to read the data back immediately after every write (read-after-write) or to store the data checksum in parent metadata such as an inode or indirect block. In the book’s model, one block write takes one I/O; read-after-write adds a verification read, for two I/Os per block — doubling the **I/O operation count** in this simple example. This does not mean real elapsed time always doubles: caches, queueing, parallelism, and the device determine latency. With a checksum in parent metadata, the newer parent expects the new contents; if the data write is lost but the metadata write persisted, they disagree. This depends on write ordering. Read-after-write only verifies the result returned by the read path; if data remains in a cache that could be lost on power failure, it does not by itself prove the bytes reached persistent media. Neither approach eliminates the case where both writes are lost.

## Scrubbing checks data that is rarely read

A checksum is checked when someone reads a block unless the system actively scans it. A rarely opened file may sit for years without anyone validating its checksum; meanwhile, its other copies may also become damaged.

Periodic scrubbing reads blocks and compares their checksums to find latent errors earlier. If trusted redundancy remains, the system may fetch a good copy or reconstruct the block and repair the damaged one. Scrubbing does not create redundancy and cannot repair data if all copies are bad. It also consumes device bandwidth, CPU, and time; scheduling and rate must be balanced against application load.

Distinguish scrubbing from rebuild/resilver: rebuild usually restores redundancy lost after a device failure; scrubbing checks the data that already exists. OpenZFS documentation distinguishes resilvering missing data from scrubbing checksums across the pool; a scrub can repair a damaged block when a valid redundant copy exists. See [OpenZFS scrub and resilver documentation](https://openzfs.github.io/openzfs-docs/Basic%20Concepts/Operations/Scrub%20and%20Resilver.html).

## Cost and protection scope

With an 8-byte checksum for a 4 KiB block, checksum storage is about 8/4096 = 0.195% of the data capacity. The CPU computes the checksum on write and recomputes it on read. Copying data and checksumming it in one pass can reduce the extra CPU work. If checksums are stored separately, extra I/O may be needed; scrubbing also adds background reads. When data is cached in RAM, the system may need to keep its checksum available while processing it; retaining checksums to protect cached contents adds RAM cost too.

Checksums detect accidental errors; they do not authenticate a sender. An attacker who can change both data and checksum can recompute the checksum. Authenticating content to someone without the key requires a MAC/HMAC or digital signature and key protection; that is a different goal from detecting device errors. [RFC 2104 describes HMAC](https://www.rfc-editor.org/rfc/rfc2104.html).

The exact feature set depends on the filesystem. ext4 has a metadata_csum feature for checking many metadata and journal structures; its name reflects the scope, not a checksum on every file's data. ext4 also has optional fs-verity for verifying read-only files with a Merkle tree. To authenticate a file against an untrusted source, an application must also trust the file digest or signature; the Merkle tree alone does not prove who created the file. Btrfs supports checksums for both data and metadata, plus scrubbing. OpenZFS verifies checksums on reads and scans data during scrubs; self-repair requires a valid redundant copy. See [ext4 checksum documentation](https://docs.kernel.org/filesystems/ext4/checksums.html), the [kernel's Btrfs documentation](https://docs.kernel.org/filesystems/btrfs.html), and [fs-verity documentation](https://docs.kernel.org/filesystems/fsverity.html).

## Do not confuse integrity, consistency, and durability

A filesystem checker such as fsck checks structure: do directories, inodes, block allocation, and metadata have valid references? A journal records transactions to recover some metadata updates after a crash. A checksum verifies that bytes match a stored signature. A backup keeps an independent copy for recovery when the primary copy is lost.

These mechanisms complement one another. A successful mount does not prove every byte in every file is correct. Journal replay does not prove data blocks escaped silent corruption. A checksum mismatch does not repair contents without another good copy. A snapshot on the same volume does not replace an independent backup.

## Check your understanding

**If block `[1, 2, 3]` changes to `[3, 2, 1]`, what does Fletcher produce?** `s₁` stays 6, but `s₂` changes from 10 to 14, so this trace is detected. This illustrates order sensitivity; it does not prove every change produces a different checksum.

**A device reports that a block is unreadable, but parity blocks remain readable. Is this an LSE or silent corruption?** It is an LSE. The read failure is detected; the system may recover through a mirror or parity if enough redundancy remains.

**Old data and its old checksum both remain after a lost write. Will a checksum beside the block necessarily detect it?** No. Both can still match. A parent checksum expecting the new version or read-after-write can detect it, with their own costs and assumptions.

**A checksum mismatch is found in a mirror. Can the system immediately repair it?** Only if it can identify the other copy as valid or has another checksum/reference to confirm it. A parity mismatch alone does not always identify which copy is correct.

**Why scrub data that has not been read recently?** Checksums are checked on reads; scrubbing proactively scans before failures accumulate and destroy all recoverable copies.

**In the simple model, an ordinary write is one I/O. How many I/Os does read-after-write use, and does that imply twice the elapsed time?** Two I/O operations; it does not imply twice the real elapsed time.

## Read next

Read [RAID rebuilds and failure modes](/en/notes/operating-system/raid-rebuild-scrubbing-and-failure-modes/) to follow redundancy during a device failure. Read [journaling and crash consistency](/en/notes/operating-system/crash-consistency-and-journaling/) to distinguish write ordering from content verification.

## Sources

- *Operating Systems: Three Easy Pieces*, Chapter 44, “Data Integrity and Protection” (supplied PDF pp. 543–553; printed chapter pp. 1–11). Historical drive-cohort measurements and device-layout examples are reported in the book’s 2014 edition.
