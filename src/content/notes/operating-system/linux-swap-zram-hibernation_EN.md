---
title: "Swap Files, zram, and Hibernation"
category: "Operating System"
tags: ["linux", "memory", "swap"]
description: "Distinguish disk swap from zram and hibernation swap; check capacity, priority, and the resume device."
updated: 2026-10-30
translationKey: "operating-system/linux-swap-zram-hibernation"
---

Linux can use a storage partition or file as swap, or compress pages in RAM with zram. Disk swap frees RAM but has slower I/O; zram trades CPU time to keep more compressed data in memory. These choices suit different workloads and neither creates new physical RAM.

## Swap holds less-active pages; it is not faster RAM

As memory pressure rises, the kernel can move less-used pages to swap to leave RAM for hotter data. If a workload repeatedly needs pages back from slow storage, the machine can thrash: the CPU waits on paging instead of doing useful work. Having swap does not guarantee that applications avoid OOM; observe paging activity, latency, and workload memory pressure.

`swapon --show` lists active swap areas; `free -h` gives an overview of RAM and swap. Multiple swap areas can have different priorities: a higher-priority area is preferred, while areas with the same priority can be used in an interleaved way. This chooses where pages go; it is not automatic tiering by device speed. [swapon(8)](https://man7.org/linux/man-pages/man8/swapon.8.html) documents activation and priority.

## Create a swap file without holes

The kernel needs to map a swap file to stable blocks. Sparse files or holes created by `truncate` or some copy methods are rejected by `swapon`; `fallocate` is not compatible on every filesystem either. Check the mount and filesystem type first. `mkswap --file --size` creates a swap file with populated blocks and suitable permissions; since util-linux 2.41, it also sets NOCOW on newly created files to support Btrfs. See [`mkswap(8)`](https://man7.org/linux/man-pages/man8/mkswap.8.html) for the options supported by the installed version:

```sh
findmnt --target /swapfile
sudo mkswap --file --size 4G /swapfile
sudo swapon /swapfile
swapon --show
```

These commands perform real changes: use a new path you have verified, because `mkswap` writes a swap signature and does not preserve old file contents. To enable it at boot, add the file to `/etc/fstab` with type `swap`; the mount-point field convention is `none`, and the last two fields are usually `0 0`. Before disabling an area with `swapoff`, check RAM and the other swap areas: the kernel must move pages currently stored there into RAM or another area, and the command can fail when memory is insufficient.

### Btrfs adds constraints

Btrfs uses copy-on-write, so a swap file must be preallocated and marked NOCOW; its extents must be on one device and one data profile. A multi-device filesystem is not automatically forbidden, but the swap file itself must satisfy the mapping requirements. The Btrfs documentation lists `btrfs filesystem mkswapfile` from version 6.1; with older tools, use a creation procedure that meets the constraints. Then activate it with `swapon`. While the file is active, its subvolume cannot be snapshotted; `balance` and `scrub` may skip related block groups. Account for this operational impact, especially if the file lives on the root filesystem. [Btrfs swapfile documentation](https://btrfs.readthedocs.io/en/latest/Swapfile.html) lists these constraints.

## Hibernation must find the right image after a new boot

Suspend-to-RAM keeps state in RAM and therefore needs power to retain memory. Hibernation snapshots memory, writes the image to persistent storage, and powers down almost all hardware; on the next start, a new kernel looks for the image and restores the old state. Hibernation therefore needs a correctly configured resume location, the device path available early enough in the initramfs, enough capacity for the image, and consistent encryption handling. Swap used for paging does not configure the resume path by itself. [Kernel system sleep states](https://docs.kernel.org/admin-guide/pm/sleep-states.html) describes the difference.

A swap partition uses `resume=` to point to the correct device. A swap file also needs a physical resume offset; on Btrfs, use `btrfs inspect-internal map-swapfile` to validate the file and obtain the correct offset rather than copying an offset from another tool. Partition, file, or encryption changes can make resume unable to find the image. Swap size therefore depends on the memory image and system policy; “always twice RAM” is not a universal formula for every workload.

## zram trades CPU for effective capacity

zram creates a block device in RAM; pages written to it are compressed and still consume memory. When data compresses well, the logical size of stored pages can exceed the RAM actually allocated by the allocator; poorly compressible data reduces the benefit while still using CPU. Inspect `zramctl` or `/sys/block/zram0/mm_stat`: `orig_data_size`, `compr_data_size`, `mem_used_total`, and `huge_pages` distinguish original data size, compressed size, actual allocated RAM, and incompressible pages. zram does not create physical RAM or persistent storage. zswap is different: it is a compressed cache in front of another swap backend, while zram is itself a swap block device. [Kernel zram documentation](https://docs.kernel.org/admin-guide/blockdev/zram.html) defines these counters.

## Check your understanding

**Does zram create free RAM capacity?** No; it compresses data and uses CPU and RAM.

**Is disk swap as fast as RAM?** No.

**Does having swap mean hibernation works?** No.

## Further reading

Memory pressure and OOM behavior show whether swap helps a workload or merely hides thrashing.
