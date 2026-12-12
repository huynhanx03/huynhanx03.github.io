---
title: "Linux storage: partitions, filesystems, mounts, and LVM"
category: "Operating System"
tags: ["linux", "storage", "mount", "lvm"]
description: "Follow a block device to its mount point, read fstab/UUID entries, and understand swap and LVM."
updated: 2026-10-28
translationKey: "operating-system/linux-storage-mounts"
---

Linux combines many filesystems into one pathname tree beginning at `/`. A filesystem on a partition or volume is attached to the tree at a **mount point**. A file's path therefore does not necessarily reveal which physical device holds it.

## From device to mount point

```text
block device → partition/volume → filesystem → mount point → pathname
```

A physical drive may contain a partition table; a partition can hold a filesystem or contribute to an LVM logical volume. UUIDs identify filesystems more reliably than `/dev/sdX` names, which can change with device discovery order.

`lsblk -f` displays devices, filesystems, and UUIDs; `blkid` reads metadata; `findmnt` shows the mount tree. Verify the target before creating a filesystem because formatting destroys data on the selected object.

## Mounting and `/etc/fstab`

Mounting attaches a filesystem to a directory. Mount options change permissions, interpretation, and I/O behavior. `/etc/fstab` describes mounts needed at boot and some options; a bad entry can stall boot or lead to emergency mode.

To mount, the system needs a source (device/UUID or logical source), filesystem type, and mount point. `mount` shows currently attached filesystems; `umount` detaches one from the tree and can fail while a process is using it. A mounted source is not always a disk that stores durable files:

| Type | What it exposes | Limitation to remember |
| --- | --- | --- |
| `proc` | An interface to kernel and running-process information; `/proc/<PID>` is per process, while `/proc/self` refers to the process reading it. | This is runtime state; some kernel-control areas are writable, and access depends on the target. [Kernel procfs docs](https://docs.kernel.org/filesystems/proc.html) |
| `sysfs` | Kernel objects such as devices, drivers, and their attributes under `/sys`. | Attribute files are kernel interfaces, not arbitrary configuration files; write only where documented. |
| `devtmpfs` | Device nodes such as `/dev/sda` through which programs access devices. | A node is an access point to a device, not the data in a filesystem itself. |
| `tmpfs` | A temporary file tree in the page cache; it can grow or shrink and may move unused pages to swap. | Contents disappear on unmount; set appropriate byte and inode limits because it still consumes memory resources. [Kernel tmpfs docs](https://docs.kernel.org/filesystems/tmpfs.html) |
| `squashfs` | A read-only, compressed filesystem, often used for distribution images or immutable root images. | Files are not edited in place; workloads that need changes require a separate writable layer. |
| `overlay` | Combines `lower` and `upper` into one visible tree; an `upper` file hides a same-named `lower` file. | The first write to a lower file copies it up to upper; deleting a lower file is represented by a whiteout. Writes consume upper-layer space. [Kernel OverlayFS docs](https://docs.kernel.org/filesystems/overlayfs.html) |

These types explain why a mount point can expose a runtime interface, temporary RAM-backed space, a read-only image, or a merged view instead of an ordinary partition. For example, `tmpfs` can fill while the disk still has free space; an `overlay` can show changes while its lower image remains unchanged. Before deleting data or changing a device, identify the filesystem type and source with `findmnt`.

`mkfs` is an interface to a filesystem-specific creation tool; for example, `mkfs -t ext4` invokes an ext filesystem creator. Creating a filesystem writes new structures to the device, so do this only after confirming the correct partition/volume and that old data is no longer needed.

After editing configuration, use system tools to validate it and test mounting with a rollback plan. On systemd, a mount can be represented as a unit. Do not mount over a directory containing needed data without understanding that the old contents will be hidden while the mount is active.

## LVM and abstraction layers

Logical Volume Manager combines physical volumes into a volume group, then allocates logical volumes. It enables more flexible resizing/combining than static partitions, but the filesystem above must support the corresponding resize and operations must occur in the right order.

LVM does not protect against device failure and does not replace RAID or backup. An LVM snapshot tracks changed blocks with capacity and performance limits; do not assume it is an independent backup.

## Swap

Swap can be a partition or file that the kernel uses to hold less-active pages. Appropriate size depends on memory pressure, workload, hibernation, and machine policy. Observe actual paging rather than looking only at the percentage of swap used.

`/etc/fstab` has six fields: source, mount point, filesystem type, options, a field retained for `dump` compatibility, and filesystem-check order at boot. The final fields still need correctly formatted values even if modern systems use them less. `UUID=` avoids dependence on `/dev/sdX` discovery order; `noauto` skips an entry during `mount -a`; options such as `ro`, `nosuid`, `nodev`, and `noexec` affect writes or interpretation. Check `mount(8)` and distribution configuration before applying options.

## Follow a data disk through four states

Assume a data disk has partition `/dev/sdb1`; we are observing one mount namespace and are not using LVM or encryption in this example. `/srv/data` exists on the root filesystem and initially contains `local.txt`. An ext4 filesystem on the partition contains `ledger.csv`. These are illustrative states, not captured command output.

| State | What is on the disk/partition? | Where does `/srv/data` lead? |
| --- | --- | --- |
| Only an empty disk | No partition boundaries or filesystem yet | Directory on the root filesystem |
| Partition table written and accepted by the kernel | `/dev/sdb1` represents a sector range, without a file structure yet | Still the directory on the root filesystem |
| Filesystem created on the partition | ext4 metadata, UUID, and its own file tree | Unchanged; creating a filesystem does not mount it |
| Filesystem mounted at `/srv/data` | ext4 contents have not moved into the root filesystem | New lookups enter ext4's root directory and see `ledger.csv` |

Partitioning changes block boundaries; formatting writes filesystem structures; mounting changes pathname-tree relationships. None of these three operations implies the other two. A block device can contain a filesystem without a partition table; swap and LVM PVs are not ext4 file trees either. Thus “no mount point” is insufficient evidence that a disk is empty.

Mounting does not delete `local.txt`; it hides it from lookups through this path. After a successful ordinary unmount, `/srv/data/local.txt` becomes visible again, while `ledger.csv` is no longer visible through `/srv/data`. A descriptor opened before the mount still references its previous object; mounting does not redirect that descriptor to the new filesystem. A filesystem can be mounted at multiple locations, so absence at one path does not establish absence of users.

These commands only inspect existing block and mount state:

```sh
lsblk -o NAME,TYPE,SIZE,FSTYPE,UUID,PARTUUID,MOUNTPOINTS
findmnt --target /srv/data
blkid /dev/sdb1
```

`lsblk` relates block layers to recognized contents; `findmnt` identifies the current mount for a path; `blkid` probes filesystem identity on a specific source. Different results are clues to investigate the correct layer, not reasons to reformat. Identification may require suitable read access. [mount(8)](https://man7.org/linux/man-pages/man8/mount.8.html) describes hidden mountpoint contents and warns that copies can duplicate UUIDs.

## UUIDs locate contents, not guarantee disk health

Filesystem and partition UUIDs have different lifecycles. Creating a new filesystem on the same partition typically changes its filesystem UUID while PARTUUID may remain; cloning a whole disk may copy both. With a clone attached alongside its source, UUID uniqueness is no longer a valid assumption. Compare serial/model, capacity, UUID, and mounts before choosing a source.

Suppose fstab previously named `/dev/sdb1`. After another drive is attached, the same contents appear as `/dev/sdc1`. UUID-based configuration can still locate the filesystem because its identity travels with the stored contents. However, when hardware is absent or an LV mapping has not been created, there is nothing for UUID resolution to find; changing a name in fstab cannot repair a missing driver or volume.

## An optional mount can make an application write to the wrong place

Consider this illustrative fstab line for a non-root ext4 filesystem; the UUID is an example value:

```text
UUID=11111111-2222-4333-8444-555555555555 /srv/data ext4 defaults,nofail 0 2
```

The six fields mean: locate by UUID, attach at `/srv/data`, use ext4, apply the options, do not use dump, and declare a non-root filesystem check when boot tooling uses the last field. This does not guarantee identical checking for every filesystem or that 2 imposes one strictly sequential order under systemd.

Suppose the disk is absent at boot. `nofail` allows boot to continue without making this mount a mandatory requirement of the filesystem target. The underlying `/srv/data` directory still exists on the root filesystem. If an application immediately creates `/srv/data/new.csv`, it may write to the root disk. When the data disk mounts later, the new file is hidden and appears to have vanished. Nothing automatically moves it to the data disk.

If a service requires the mount, declare that relationship at the service, for example `RequiresMountsFor=/srv/data` in `[Unit]`, and handle I/O errors in the application. It adds requirement and ordering dependencies for mounts needed to reach that path; it does not promise continued device health after startup. Letting the machine boot with `nofail` and requiring the mount for one service are separate decisions. [systemd.mount](https://www.freedesktop.org/software/systemd/man/257/systemd.mount.html) and [systemd.unit](https://www.freedesktop.org/software/systemd/man/latest/systemd.unit.html) explain those relationships.

`findmnt --verify --verbose` checks fstab configuration; it cannot prove a device will be present at the next boot. `mount -a` can actually change several mounts, so it is not read-only validation. On systemd systems, changes to fstab require the manager to reread generated configuration; that differs from mounting everything or restarting an application.

## Read-only and recovery have boundaries

`ro` prevents normal writes through the filesystem mount; it does not mean no bytes on the disk can change. With ext4, the kernel can replay the journal during a read-only mount and thereby write metadata to the device. `ro,noload` prevents replay but can expose inconsistent state after an unclean shutdown. Evidence preservation or recovery needs a deliberate goal and often an appropriate copy; changing filesystem type to bypass journaling is not a general repair procedure. [Kernel ext4 documentation](https://docs.kernel.org/admin-guide/ext4.html) specifies both conditions.

`errors=remount-ro` is a policy for ext4 filesystem errors, including errors during operation; it does not merely retry a failed initial mount. If a filesystem becomes read-only, inspect kernel logs and device state before forcing writes. `fsck` dispatches to filesystem-specific checkers; do not repair a read-write mounted ext4 filesystem. “Root is read-only” is not a blanket safe exception for every checker; follow the tool's documented offline procedure.

## Change one layer

**1. `/dev/sdb1` exists but `findmnt` shows no mount. Should mkfs make it appear?** No. The partition may already hold a valid filesystem, PV, or swap; inspect contents and configuration first. Creating a filesystem does not register a mount.

**2. An application creates a file before the data disk mounts, then the file disappears. Was it deleted?** That is not established. In this timeline the new mount hides the file on the root filesystem; inspect mounts and storage objects before inferring data loss.

**3. Two cloned disks share a UUID. Does replacing `/dev/sdX` with UUID resolve selection?** No. Distinguish source and clone and deliberately resolve duplicate identity; UUIDs neither authenticate hardware nor guarantee uniqueness after cloning.

**4. Does mounting ext4 `ro` from a live USB guarantee no disk changes?** No. Journal replay can write. Using `noload` has consistency consequences; recovery goals determine the procedure.

## Summary

- Mounting attaches a filesystem to the unified pathname tree.
- UUIDs are more stable than device enumeration order, but still verify the target.
- `fstab` declares mounts; errors can affect boot.
- LVM adds flexible volume management but does not create redundancy or backups by itself.
- Swap backs less-used pages; it is not as fast as RAM.

## Check your understanding

**Must `/home` be on the same partition as `/`?** No. It can be a separate mounted filesystem.

**Is an LVM snapshot a backup on another device?** Not necessarily; it usually shares the same storage pool.

**Will `/dev/sdb` keep the same name after reboot?** Not guaranteed. Use stable identifiers and verify the device.

## Read next

If a mount or boot service fails, logs and dependencies help identify the failing layer.

## Sources

Brian Ward, *How Linux Works*, 3rd ed., chapter 4, pp. 69–115, especially §§4.1–4.2 and §4.4. This article develops the administration path; inode mechanics, journaling, and crash consistency have separate articles. Linked kernel, util-linux, and systemd documentation was read on 2026-10-27. Examples predict state; no disks, mounts, or services were changed during this editorial pass.
