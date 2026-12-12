---
title: "Disks, partitions, filesystems, and UUIDs"
category: "Operating System"
tags: ["linux", "storage", "filesystem", "partition"]
description: "Trace partition boundaries, sector units, alignment, and the steps for changing a partition table while tracking which state the system sees."
updated: 2026-10-28
translationKey: "operating-system/linux-disk-partitions-filesystem-uuid"
---

When Linux sees a data drive, we usually encounter several connected layers: a block device, a partition, a filesystem, and then a mount point. `mkfs` acts on a filesystem; a partition editor changes boundaries in the partition table; `mount` attaches an existing filesystem to the directory tree. If we treat these as one operation, it is easy to assume that changing one layer automatically repairs the others.

This note follows a data drive from identifying the device, to reading partition locations exactly, checking alignment, and seeing how the kernel updates its view of a changed table. The partition-editing commands below are learning examples. Replace the device name with a verified disk, and do not run them on a drive that contains data you need to keep.

## From a device to a filesystem

On many current machines, a GPT describes regions on a block device. Linux can expose each region as its own device, for example `/dev/nvme0n1p1`. A filesystem is created inside that region or on another layer such as a logical volume. A mount then attaches the filesystem to a directory, such as `/data`.

We can start with a read-only map:

```sh
lsblk --bytes -o NAME,PATH,SIZE,TYPE,MODEL,SERIAL,LOG-SEC,PHY-SEC,FSTYPE,UUID,PARTUUID,MOUNTPOINTS
```

Read each column as an answer to a particular question: `TYPE` distinguishes a disk from a partition; `SIZE` shows capacity; `FSTYPE`/`UUID` describe a detected filesystem; `PARTUUID` identifies a partition; and `MOUNTPOINTS` shows where a filesystem is attached. `MODEL` and `SERIAL` may be blank when a device does not provide them. Available columns vary with the `util-linux` version; if a column is unsupported, inspect `lsblk --list-columns` and choose one that exists.

`lsblk` presents relationships between block devices; `blkid` reads filesystem signatures and identifiers; `findmnt` shows current mounts. None of these commands proves that a drive is healthy or that its data has a recoverable backup.

## Read boundaries in exact units

A partition table records the starting and ending locations of each region. In the example below, a partition starts at sector 2,048 and ends at sector 411,647. Both endpoints are included, so the number of sectors is:

```text
411,647 − 2,048 + 1 = 409,600 sectors
409,600 × 512 bytes = 209,715,200 bytes = 200 MiB
2,048 × 512 bytes = 1 MiB from the start of the device
```

The `+1` is needed because both the first and last sectors belong to the partition. Without it, the calculation is short by one sector. A start at sector 2,048 also shows why the unit matters: with 512-byte sectors, the offset is 1 MiB.

Inspect the table with `fdisk -l /dev/DEVICE`, or ask GNU Parted to display explicit sector units:

```sh
sudo parted /dev/DEVICE unit s print
```

Read the unit description printed by the tool. The word “sector” does not always mean a 512-byte physical block: a device may expose 512-byte logical sectors and 4 KiB physical blocks, or use 4 KiB logical sectors. Human-readable sizes such as `G` or `M` are also rounded. When checking a boundary, use the original start, end, and unit instead of comparing only the easy-to-read size.

## Alignment follows device limits

The logical block size is the smallest unit the device lets the operating system address. The physical block size describes its physical write unit; it may be larger than the logical block size. For example, a device may have 4 KiB physical blocks while exposing 512-byte logical blocks. If a partition starts at an unsuitable offset, a small I/O can cross a physical boundary and require extra work from the device.

RAID may also report minimum or preferred I/O sizes based on its stripe. So there is no single rule like “align every drive to this fixed number of sectors” that fits every topology. Inspect the kernel and device information:

```sh
lsblk --topology /dev/DEVICE
cat /sys/block/DEVICE/queue/logical_block_size
cat /sys/block/DEVICE/queue/physical_block_size
cat /sys/block/DEVICE/queue/minimum_io_size
cat /sys/block/DEVICE/queue/optimal_io_size
```

Replace `DEVICE` in the sysfs paths with the kernel disk name, such as `nvme0n1`, not a partition name. Some values may be zero or may not be reported by the device. Current partitioning tools usually choose a reasonable start from the limits they can observe. We can still check partition 1 with:

```sh
sudo parted /dev/DEVICE align-check optimal 1
```

An `aligned` result means the start meets the `optimal` criterion Parted could determine. It is not a benchmark, does not prove every workload will run faster, and does not replace understanding a RAID or mapper topology.

## Editing the table has a commit boundary

Before writing a table, identify exactly which device will change. A name such as `/dev/sdX` can change after device discovery; cross-check capacity, model/serial, child partitions, UUIDs, and mount points. Make sure filesystems on the target drive are unmounted and check for layers holding the device, such as LVM, RAID, or encryption. Data that must survive needs a data backup whose restore has been checked.

You can save a description of the partition layout before editing:

```sh
sudo sfdisk --dump /dev/DEVICE > device-layout.sfdisk
```

This file describes the layout; it is not a copy of the filesystem data. Restoring a layout may also restore PARTUUIDs. Copying it to another drive can create duplicate identifiers, so restoration is not an innocuous step.

With `fdisk`, changes are prepared in the session so you can print and inspect them before writing. A learning session on a disposable drive can follow this sequence:

```text
sudo fdisk /dev/DEVICE
  p   print the current table
  n   define a new partition
  p   review its start, end, and size
  w   write the reviewed table
```

If you find a mistake before writing, `q` exits without saving the pending changes. `w` is the commit boundary: from that point, the partition table on the device has changed. GNU Parted works differently; editing commands can write their changes as they run, so do not assume that exiting the program will undo them.

Writing the table and updating the kernel are related but distinct states. After the write, the kernel must reread the table to update the partition devices it exposes. If a partition is in use, the kernel may refuse that reread. Do not infer that the current device nodes reflect the new table: the device may store the new table while the kernel still uses its old view. Stop related workloads, unmount the filesystems, or schedule the update for a maintenance window; then verify again with `lsblk` and `findmnt`.

## A new partition does not contain a filesystem yet

Creating a partition only defines a block region. It does not create a filesystem or mount it. Before running a filesystem-creation command, verify the target partition again and make sure it contains no data you need: `mkfs` writes a new filesystem structure to the device.

Resizing also crosses layers. Increasing a partition does not automatically increase its filesystem; the filesystem needs its own suitable resize tool. Shrinking is more dangerous: if the filesystem has not been shrunk first, its data may lie outside the new partition boundary. Not every filesystem supports shrinking.

## Stable identifiers and persistent mounts

Names such as `/dev/sdX` or an NVMe path describe how the kernel discovered a device; they are not stable identifiers for boot configuration. A UUID identifies a filesystem, a PARTUUID identifies a partition, and a label is an administrator-assigned name. Use `blkid` to inspect signatures and `findmnt` to compare them with mounted filesystems.

`/etc/fstab` commonly uses UUIDs to select filesystems across boots. Duplicate UUIDs can appear after cloning a filesystem, making a UUID reference ambiguous. An incorrect UUID or filesystem type can make a boot-time mount fail. `nofail` changes how a missing device is handled, but it does not make the device appear or prove the data is ready. After editing the configuration, test the mount and inspect the result before the next boot.

## Check your understanding

**Is a partition the same thing as a filesystem?** No. The partition table describes a block region; the filesystem is a separate data structure inside it.

**If a table says start 2,048 and end 411,647, how many sectors are there?** There are 409,600 because both endpoints count: `411,647 − 2,048 + 1`.

**`fdisk` showed a new table, but the kernel refused to reread it because a partition is in use. Does `lsblk` definitely show the table just written?** No. The table on the device and the partition devices the kernel currently uses may be out of sync. Stop the workload, unmount the filesystem, or perform the update during maintenance, then check again.

**Exercise:** A device has 512-byte logical sectors. A partition runs from sector 4,096 through sector 528,383. Calculate its offset and size.

**Answer:** The offset is `4,096 × 512 = 2,097,152 bytes = 2 MiB`. The number of sectors is `528,383 − 4,096 + 1 = 524,288`; multiplying by 512 bytes gives `268,435,456 bytes = 256 MiB`. This describes the partition's size; it does not tell us whether a filesystem inside it has been created or expanded.

## Sources

- Brian Ward, *How Linux Works*, 3rd ed., Chapter 4, §§4.1.1–4.1.5: viewing and changing tables, calculating start/end, kernel rereads, storage devices, and alignment.
- [`fdisk(8)`](https://man7.org/linux/man-pages/man8/fdisk.8.html), [`sfdisk(8)`](https://man7.org/linux/man-pages/man8/sfdisk.8.html), and [`lsblk(8)`](https://man7.org/linux/man-pages/man8/lsblk.8.html): current `util-linux` usage and the meaning of related operations and output.
- [GNU Parted Manual](https://www.gnu.org/software/parted/manual/): location units, partition creation, and alignment checks.
- [Linux kernel sysfs block ABI](https://docs.kernel.org/admin-guide/abi-stable.html#symbols-under-sys-block): logical/physical block sizes, alignment offsets, and I/O topology exposed by the kernel.
