---
title: "LVM and device mapper: flexible storage layers"
category: "Operating System"
tags: ["linux", "storage", "lvm"]
description: "Trace how physical volumes, volume groups, and logical volumes map to block devices, and learn a safe inspection workflow."
updated: 2026-10-28
translationKey: "operating-system/linux-lvm-device-mapper"
---

Disk partitions divide a device into fixed regions. LVM adds a management layer: multiple physical regions can form a pool, and logical volumes are allocated from that pool. A filesystem still needs to be created on a logical volume and mounted as usual.

## Three main concepts

- **Physical Volume (PV):** a device or partition managed by LVM.
- **Volume Group (VG):** a capacity pool combined from one or more PVs.
- **Logical Volume (LV):** a logical block device allocated from a VG.

The kernel's device mapper implements block mappings; LVM manages metadata and configures those mappings. LVM does not create data copies, replace RAID, or replace backups.

PVs are divided into fixed-size physical extents (PEs) within the VG; an LV’s logical extents map to those physical extents, and the LV appears as a block device. The capacity allocated to an LV differs from the filesystem space in use inside it. `pvs`, `vgs`, and `lvs` show views by PV, VG, and LV respectively; `vgdisplay` or `lvdisplay` provide additional metadata for an investigation.

LVM2 is primarily a userspace toolset: it reads PV/VG/LV metadata, calculates mapping segments, and loads them into the kernel's device mapper. The kernel handles I/O by mapping LV offsets to blocks on one or more PVs. `dmsetup info` and `dmsetup table` can help inspect the low-level mapping; most administration should use LVM commands rather than editing device-mapper tables directly.

## Trace a filesystem

A possible path is `NVMe → partition → PV → VG → LV → filesystem → mount point`. `lsblk -f` shows the block/filesystem layout; `pvs`, `vgs`, and `lvs` inspect LVM layers; `findmnt` shows mount points. When troubleshooting, follow each layer to identify what is missing or full.

## LVM reads metadata before loading mappings

Each PV has its own identity. A metadata area on one or more PVs stores a description of the VG: which PVs belong to it, which segments make up each LV, and where those segments reside. LVM cannot infer a layout from the VG name alone; it must discover PVs, group them by UUID, check for required members, and rebuild the mapping table. The metadata sequence number identifies a version of the VG description and helps distinguish metadata copies from different update points; it is not a copy of file data. The number and placement of metadata areas depend on how a PV was created; do not assume one fixed location on every disk. [pvcreate(8)](https://www.man7.org/linux/man-pages/man8/pvcreate.8.html) and [LVM metadata layout](https://docs.redhat.com/en/documentation/red_hat_enterprise_linux/10/html/configuring_and_managing_logical_volumes/troubleshooting-lvm#lvm-metadata-and-their-location-on-disk) describe the headers and metadata areas.

There are two sides to the process. LVM userspace tools scan PVs and parse metadata; then they ask the kernel device mapper to create block devices with segment mappings. The kernel handles I/O using the loaded table; it does not reread all metadata on every file access. Thus an LVM command can know about a VG/LV while its filesystem is not mounted; conversely, a PV-discovery failure can leave mappings incomplete before the filesystem is even considered.

Different reports answer different questions:

| Question | Inspection command |
| --- | --- |
| Which PVs were found, with which UUIDs and VG membership? | `pvs -o pv_name,pv_uuid,vg_name,pv_attr,pv_size,pv_free` |
| How many PVs/LVs and free extents does a VG have, and which devices are missing? | `vgs -o +devices` and `vgdisplay` |
| Which PVs hold an LV's segments? | `lvs -a -o +devices` |
| What mapping has the kernel loaded? | `dmsetup info` and `dmsetup table` |

In `vgdisplay`, `PE Size`, `Total PE`, `Alloc PE`, and `Free PE` describe extents at the VG layer. The displayed GiB/MiB values may be rounded; if LV creation reports insufficient capacity while `VFree` looks large enough, check the exact `Free PE` count instead of relying on the rounded value. [RHEL 10: LVM rounding](https://docs.redhat.com/en/documentation/red_hat_enterprise_linux/10/html/configuring_and_managing_logical_volumes/troubleshooting-lvm#rounding-errors-in-lvm-output) explains this case.

`/dev/dm-N` is a kernel device number assigned while a mapping is active and may change; names based on VG/LV under `/dev/<VG>/<LV>` or `/dev/mapper/` are easier to identify. PVs, VGs, LVs, and device-mapper devices have different identifiers. If two VGs have the same name, the VG UUID helps distinguish them; do not assume every UUID in one report refers to the same object.

## A PV is missing: establish what remains before changing metadata

When a PV is absent, LVM may still read metadata describing the VG but cannot read extents stored on the missing disk. If an LV spans that PV, its missing region is not reconstructed from the remaining extents; the filesystem above it may be unusable. Mirrored or RAID LVs have their own failure behavior, depending on the mapping type and which copies remain healthy. A `vgs` report showing a large VFree value does not prove that every LV can be read.

Investigate in the order that changes the least state: confirm the device by serial/UUID and kernel logs; inspect `pvs`, `vgs -o +devices`, and `lvs -a -o +devices`; check the cable, enclosure, multipath, or LVM device filters; then compare the latest metadata in `/etc/lvm/backup` and `/etc/lvm/archive`. `pvscan` can update runtime discovery state; use it to diagnose discovery, not as data recovery. LVM may report that an old device name is missing even when a new path has appeared, so UUIDs and the `devices` report matter more than `/dev/sdX` names.

`vgcfgbackup` saves **VG configuration metadata**, by default under `/etc/lvm/backup`; it does not back up file contents in an LV. Keep a copy of this metadata outside the VG's failure domain if recovery depends on it. `vgcfgrestore` writes configuration back to devices; restoring the wrong VG, PV UUID, or point in time can produce a wrong mapping and data loss. Consider it only after establishing that the problem is metadata while data extents remain intact, preserving a suitable copy, and following the distribution's documented procedure. [vgcfgbackup(8)](https://man7.org/linux/man-pages/man8/vgcfgbackup.8.html), [vgcfgrestore(8)](https://man7.org/linux/man-pages/man8/vgcfgrestore.8.html), and [RHEL 10: troubleshooting LVM](https://docs.redhat.com/en/documentation/red_hat_enterprise_linux/10/html/configuring_and_managing_logical_volumes/troubleshooting-lvm) distinguish these steps.

## Resizing with care

Extending an LV requires free extents in the VG or an additional PV. The filesystem usually needs to be extended separately afterward; ordering and online support depend on the filesystem. Shrinking is riskier: the filesystem must support it, it often needs to be unmounted, and the filesystem must be shrunk before the LV so data is not cut off.

To remove a PV from a VG, first move extents currently stored on it and ensure the remaining pool has enough capacity; changing metadata to “no longer a PV” does not move data. Creating a PV, adding it to a VG, allocating an LV, and creating a filesystem are separate state changes. An entire disk can be used directly as a PV, although a partition makes boundaries and identification clearer. Before removing an LV or PV, identify its data, mounts, and dependent segments.

Some versions of `lvresize` offer an option to coordinate filesystem resizing (for example, `-r`), but still verify the filesystem, mount state, and tool support on the actual system. Increasing LV size does not automatically mean the filesystem uses the new capacity; reducing an LV before shrinking its filesystem can truncate data.

Do not run `pvcreate`, `lvremove`, or formatting commands on a device without confirming its exact name, mount state, backups, and metadata. `/dev/sdX` names can change between boots; UUIDs or stable paths help avoid mistakes.

## A snapshot is not a backup

An LVM snapshot commonly uses copy-on-write or thin provisioning to record a point-in-time state. It may help with consistent backups or testing, but a snapshot in the same VG still depends on the same storage. A full snapshot pool or device failure can invalidate it; maintain an independent backup process.

`vgcfgbackup` is not a data snapshot either: it saves a configuration description, not filesystem content blocks. These copies protect different failure layers.

## Where does a request crossing a segment boundary go?

Suppose LV `data` uses two PVs with this illustrative linear table. Each row gives the LV start, segment length, mapping type, destination device, and offset on that device. PV_A/PV_B are symbols rather than runnable device paths:

```text
0     4096 linear PV_A 2048
4096  4096 linear PV_B 2048
```

The first segment covers LV sectors 0–4095; the second covers 4096–8191. Linear mapping computes `source_offset + (LV_sector - segment_start)`. Reading sector 5000 selects the second row: the relative offset is `5000 - 4096 = 904`, so the request reaches sector `2048 + 904 = 2952` on PV_B. Sector 4095 still reaches PV_A at 6143; the next sector, 4096, jumps to PV_B at 2048. A multi-sector request crossing the boundary must use the corresponding mappings.

These are the device-mapper table's logical 512-byte sectors, not a claim that every SSD physically reads/writes in 512-byte units or that the filesystem uses 512-byte blocks. The kernel maps I/O through its loaded table; it does not scan all LVM metadata on every file read. Userspace LVM tools first read metadata, identify volumes, and load the table. [Kernel dm-linear](https://docs.kernel.org/admin-guide/device-mapper/linear.html) describes linear mapping.

Using two PVs does not create redundancy. If PV_B disappears, the LV regions mapped there do not acquire copies on PV_A. Spanning disks is a capacity arrangement; fault tolerance needs an appropriate additional configuration, and backups remain independent.

## VG free space differs from filesystem free space

Suppose a VG's PVs contain 1000 extents of 4 MiB each; ignore metadata outside those extents for this calculation. An LV receives 100 extents, or 400 MiB. Files inside its filesystem use about 40 MiB. The VG still has **900 unallocated extents**, not 990: LVM knows that 400 MiB belongs to the LV and does not reclaim 360 MiB because the filesystem holds little data. This example uses a conventional LV, not thin provisioning.

Allocating 50 more extents makes the LV 600 MiB and leaves the VG with 850 free extents. But without filesystem resizing, `df` may still report a filesystem of roughly 400 MiB. Only a successful filesystem grow makes it manage the new region; available capacity also depends on metadata, reserved blocks, and existing data. Thus `vgs`, `lvs`, and `df` answer different questions.

Reversing the operation does not mean cutting off an “empty tail.” Even with only 40 MiB of files, allocated blocks and metadata may lie beyond the proposed size. The filesystem must rearrange/check its structures before the LV is reduced, and only when that filesystem/tool supports shrinking in the current state. A coordinated `-r` operation may help, but inspect each stage's outcome; resizing several layers is not an automatic transaction that rolls back every failure.

## Reason from the table

**1. A request starts at sector 4095 and reads two sectors. Are both on PV_A?** No. The first belongs to PV_A and the second to PV_B; both segment mappings are needed.

**2. Most files are deleted from a conventional LV. Does VG `VFree` automatically rise?** No. The filesystem gains free blocks; extents allocated to the LV remain allocated.

**3. `lvs` reports 600 MiB but `df` remains around 400 MiB after expansion. Is 200 MiB definitely lost?** No. Check whether the filesystem was grown and whether df inspects the intended mount. Compare the same layer and units before drawing conclusions.

## Check your understanding

**Is an LV a filesystem?** No. It is a block device; it still needs a filesystem or other suitable content.

**Does an LVM snapshot replace an external backup?** No.

**Is it safe to shrink an LV before shrinking the filesystem?** No. The wrong order can truncate filesystem data.

## Read next

After understanding block devices and logical volumes, study filesystems, mount options, and how the kernel resolves paths.

## Sources

Brian Ward, *How Linux Works*, 3rd ed., §4.4, pp. 96–110: PV/VG/LV, extents, resizing, and device-mapper tables. New numerical examples expose segment boundaries and two kinds of free space; no volume creation/removal/resize commands were executed. Linked kernel documentation was checked on 2026-10-27.
