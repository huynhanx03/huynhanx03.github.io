---
title: "Kernel, bootloader, and initramfs: how Linux starts"
category: "Operating System"
tags: ["linux", "kernel", "boot", "initramfs"]
description: "Follow the path from firmware to the kernel and root filesystem, and learn where to investigate when boot fails."
updated: 2026-10-29
translationKey: "operating-system/linux-kernel-boot-and-initramfs"
---

When a computer powers on, Linux cannot immediately run applications. Firmware must find a boot device, a bootloader loads the kernel, and many systems use a temporary environment to locate and mount the real root filesystem. Each stage has a distinct responsibility, so boot failures are often diagnosed in this order.

## From firmware to bootloader

On a UEFI machine, firmware initializes the platform and uses its Boot Manager to select a UEFI application according to the boot configuration. The EFI System Partition commonly contains `.efi` programs; GRUB may provide a menu for selecting a kernel and command-line parameters.

UEFI entries, Secure Boot, and signature-verification chains are explained in the separate [UEFI Boot Manager and Secure Boot note](/en/notes/operating-system/linux-boot-process/).

The bootloader is not the Linux kernel. It selects and loads the kernel and initramfs into memory, then transfers control. Kernel parameters such as `root=`, `ro`, or `quiet` affect the kernel's startup phase.

## Kernel and initramfs

The kernel initializes memory, the scheduler, essential drivers, and subsystems. At a high level, it inspects CPUs and memory, brings up buses, discovers devices, and initializes further subsystems before mounting root and starting userspace. The important point is dependency order: a storage driver may depend on a bus or another subsystem being ready first. The real root filesystem may be on an NVMe device that needs a driver, inside an encrypted volume, on LVM, or on a network device; the kernel cannot read the place that contains the system if it lacks the required components.

The initramfs is a small root filesystem loaded alongside the kernel. A startup program inside it can load modules, unlock encrypted storage, assemble RAID or LVM, and locate and mount the real root. It then hands control to the installed system; the root-switching method depends on the kernel, rootfs, and distribution tools. The initramfs is not the permanent root filesystem.

## Initrd, initramfs, and the root handoff

The filename `initrd.img` does not tell you the image format. An **older initrd** was a filesystem image presented by the kernel as a RAM-backed block device. A **modern initramfs** is commonly a cpio archive that the kernel extracts into its initial in-memory rootfs. The kernel can recognize a cpio archive even when the boot configuration and filename still call it `initrd`; inspect its contents or use the distribution's tools rather than guessing from its name. Image generators include `mkinitramfs`, `dracut`, and distribution-specific tools.

The initramfs is a temporary stop: `/init` finds and prepares the installed root, often mounting it at a temporary path such as `/sysroot`, then hands PID 1 over to the installed system's init.

```text
kernel extracts initramfs → /init loads drivers/unlocks/assembles storage
                          → mount real root → switch root → exec installed init
```

The book uses “pivot” for the idea of moving from the temporary root to the real one. The concrete method depends on the kernel version and rootfs layout. Linux 7.0 and later use `nullfs` as the immutable root of the mount tree, allowing `pivot_root(2)` to switch away from initramfs; current kernel documentation describes this as the preferred path. Many older systems use `switch_root`: the helper moves mounts that must remain, such as `/proc`, `/dev`, `/sys`, and `/run`, recursively removes the temporary root's contents, makes the real root `/`, and execs its init. Removing the temporary contents reclaims memory. `switch_root` can delete every file under the current root, so it belongs to a suitable early-userspace handoff, not casual cleanup on an operating system that is already running. Some older man pages still say rootfs cannot be pivoted; check their version against the kernel 7.0 `nullfs` change.

## PID 1 and userspace

When initramfs contains `/init`, the kernel has already started it as PID 1 before the real root is ready. It prepares root and hands control to the system init through `exec`, retaining PID 1. Without an initramfs `/init`, the kernel can mount root and start init directly. On many distributions the final init is systemd, which starts services and targets for user login. See the [kernel initramfs documentation](https://docs.kernel.org/filesystems/ramfs-rootfs-initramfs.html).

## Narrowing down a boot failure

If firmware cannot see the disk, check the hardware and boot order. If GRUB appears but no suitable kernel does, inspect the boot configuration and EFI partition. If the kernel panics while looking for root, focus on `root=`, storage drivers, initramfs, UUIDs, encryption, and LVM or RAID configuration. If the system reaches emergency mode, the kernel has already run; the failure is more likely in mounts, the filesystem, or a userspace service.

Useful tools after entering the system include `journalctl -b`, `dmesg`, `lsblk -f`, `blkid`, `findmnt`, and `systemctl --failed`. From a live USB, you can inspect the disk's filesystem and configuration without booting that installation.

### Read logs as evidence about each stage

`journalctl -k -b` filters kernel messages from the current boot; `journalctl -b` shows messages retained for that boot, including service messages. Use `journalctl -k -b -1` or `journalctl -b -1` for the previous boot if that boot's journal was retained. `-k` filters for kernel logs, while `dmesg` reads the kernel ring buffer; neither replaces service logs. A system without journald may write kernel messages to a file such as `/var/log/kern.log`. The [`journalctl` manual](https://www.freedesktop.org/software/systemd/man/255/journalctl.html) defines boot and kernel filters; [`systemd-journald` documentation](https://www.freedesktop.org/software/systemd/man/261/systemd-journald.html) explains that volatile journals live under `/run` and are lost at reboot, while persistent journals can be retained across boots until rotated or removed by retention policy.

Log wording varies with the kernel, distribution, and version. In the book's example, `Freeing unused kernel memory` reports kernel cleanup of memory it no longer needs; it does not show that real root has mounted. `Run /init as init process` means the kernel is starting its first userspace init program. If the bootloader supplied an initramfs with `/init`, that program may be the temporary init in RAM rather than the init on the installed root. A line such as `systemd[1]: ... running in system mode` shows systemd logging as PID 1 in that environment; if the initramfs also uses systemd, this alone does not prove that the system has switched to real root or is ready for login. Correlate the marker with messages about finding and mounting root and handing root over before deciding which stage completed.

**Scenario:** the journal contains `Run /init as init process`, then the machine stops because it cannot find root. What is established, and what is still unknown? The kernel started its first userspace init, commonly the initramfs `/init` in this setup; the log does not prove that real root was found, mounted, or handed over. Next, read `/proc/cmdline`, check whether the device appeared, and verify that initramfs contains the needed driver and tools.

## Two uses of root, two different responsibilities

Assume a UEFI machine has three partitions: p1 holds the ESP, p2 holds a separate `/boot` filesystem, and p3 is a PV for VG `system`, which allocates LV `root` containing ext4. In running Linux, p2 mounts at `/boot`, while the LV mounts at `/`. `BOOT_UUID`, `ROOT_UUID`, and `K` below are placeholders for reasoning, not a runnable configuration:

```text
GRUB: search --fs-uuid --set=root BOOT_UUID
GRUB: linux /vmlinuz-K root=UUID=ROOT_UUID ro
GRUB: initrd /initramfs-K.img
```

`search` sets **GRUB's** `root` variable to p2's filesystem so GRUB can read the image files. With this separate `/boot` layout, the kernel is `/vmlinuz-K` to GRUB but `/boot/vmlinuz-K` to Linux after p2 is mounted. If `/boot` shares the root filesystem, menu paths usually differ. Do not add or remove `/boot` from a path without identifying the filesystem GRUB is reading.

`root=UUID=ROOT_UUID` is part of the command line passed to Linux and early userspace; it selects the LV filesystem that must become the real `/`. Two different UUIDs can therefore be correct. GRUB can read p2 and load the kernel successfully while Linux still cannot locate the LV. Likewise, `insmod` in the menu loads a **GRUB** module, not a Linux `.ko` module. [GNU GRUB search](https://www.gnu.org/software/grub/manual/grub/html_node/search.html) describes filesystem search and variable assignment.

In the `linux` line, `ro` requests that the root filesystem start read-only; `rw` requests read-write mode. When root sits behind LUKS/LVM, early userspace may locate devices, run a configured checker, and mount or switch to root. Thus `ro` does not prove that a full `fsck` ran on every boot: systemd checks according to configuration and filesystem conditions, and root may already have been checked in the initramfs. `/proc/cmdline` shows the parameters used by the current boot, which is more useful than only inspecting a configuration file you edited. Parameters may be handled by the kernel, initramfs, or init; check the documentation for the specific parameter. The [kernel command-line reference](https://docs.kernel.org/admin-guide/kernel-parameters.html) describes `root=`, `ro`, and `rw`; [systemd-fsck](https://www.freedesktop.org/software/systemd/man/latest/systemd-fsck@.service.html) documents filesystem-check conditions.

An unfamiliar token is not necessarily ignored. Under kernel parsing rules, some unrecognized parameters without a dot can be passed to init: `key=value` becomes an environment variable, while a bare token becomes an argument. If an initramfs `/init` runs before the final init, that program may receive or handle the token first. When a flag appears to “do nothing,” identify which component receives it and inspect the actual command line and logs instead of guessing at alternate spellings or options.

The book's `-s` example is an argument asking the `init` program to select single-user mode; the kernel does not switch into a universal state named “single-user.” systemd has its own parameters, which systemd reads from the command line: `systemd.unit=rescue.target` selects the installed system's boot unit, while `rd.systemd.unit=rescue.target` applies to systemd running in the initramfs. `single` and `1` are shortcuts to the rescue target in current systemd. Selecting a target only works once the corresponding systemd manager runs; it cannot fix a disk the kernel cannot see or a root filesystem it cannot mount. See the [rescue and emergency targets note](/en/notes/operating-system/linux-boot-targets-rescue-emergency/) to compare those environments. [systemd 262 kernel command-line documentation](https://www.freedesktop.org/software/systemd/man/262/kernel-command-line.html) defines the scope of `systemd.unit=`/`rd.systemd.unit=`; [systemd.special 262](https://www.freedesktop.org/software/systemd/man/262/systemd.special.html) describes the rescue target.

The ESP lets firmware locate `.efi` programs such as shim or GRUB; it need not contain Linux's `/`. The ESP, a `/boot` filesystem, and the root filesystem may occupy three different partitions. The partition scheme, firmware boot entry, and `/boot` location are related but distinct configuration choices.

## Follow the kernel image to the installed system's init

With the layout above and an initramfs containing the necessary LVM tools, the predicted sequence is:

| Stage | State already available | Remaining work |
| --- | --- | --- |
| GRUB reads images | Kernel image, initramfs, and command line are in RAM | Transfer control to the kernel |
| Kernel runs | Initialize CPU, memory, and available drivers; unpack initramfs | Execute `/init` in the temporary environment |
| Early userspace runs | `/init` is PID 1 and can read tools/modules from RAM | Discover storage, read LVM metadata, create the LV mapping |
| Real root is available | The LV block device contains ext4 with the requested UUID | Mount it temporarily, for example at `/sysroot` |
| Root handoff | Early userspace has prepared the real root | Switch root and exec the installed init, retaining PID 1 |
| Installed init runs | Configuration, libraries, and units are accessible on the real root | Start remaining mounts, services, and login sessions |

This is dependency order, not a timeline of fixed durations. A driver needs its bus/subsystem first; LVM needs visible PVs before mappings exist; mounting needs filesystem support. Encrypted storage adds unlocking at the correct layer. LVM on LUKS requires unlocking the encryption layer before reading its PV, unlike LUKS inside an already activated LV.

Initramfs resolves “the module is on the disk that needs this module to be readable”: the bootloader places required tools and module copies in RAM first. But an image missing a module, volume activation tool, key configuration, or compatibility with the chosen kernel cannot automatically read root. After hardware/kernel/storage changes, inspect the image for the **kernel that will boot**, not only modules present on the current real root.

A filename such as `initrd.img` does not reveal its contents. Initramfs is commonly a cpio archive, possibly compressed or made of multiple components. Use the distribution's inspection tool, such as `lsinitramfs`/`unmkinitramfs` or dracut's `lsinitrd`, rather than assuming every image is one gzip stream. [Kernel initramfs documentation](https://docs.kernel.org/filesystems/ramfs-rootfs-initramfs.html) explains `/init` and the archive mechanism.

Omitting initramfs is valid only if the kernel and boot configuration still supply every dependency needed to mount root and execute init. For example, filesystem UUID lookup is commonly handled by early userspace; `root=UUID=...` working with an initramfs does not establish equivalent resolution without it. [GRUB root identification](https://www.gnu.org/software/grub/manual/grub/html_node/Root-Identification-Heuristics.html) explains why UUID/PARTUUID selection depends on the boot path.

## Let the error identify the unfinished stage

Suppose a kernel update leaves the machine at an initramfs shell waiting for root. This shell establishes that the kernel and some early userspace run, not that the LV exists or real root is mounted. Start with evidence, then choose a hypothesis:

1. Read `/proc/cmdline` to find what **this boot** requested. A configuration file on disk may have changed without the bootloader using it.
2. Inspect block devices and kernel messages with tools available in the rescue image. If the underlying disk is absent, investigate drivers, controller, connections, and discovery; editing fstab does not create a disk.
3. If disk/PV exist but LV does not, investigate metadata and LVM activation/mapping. `pvs`, `vgs`, and `lvs` help if available; not every rescue shell includes every command.
4. If the LV exists but its UUID differs from the command line, consider wrong-volume selection, reformatting, or cloned identity. The root filesystem UUID is not a VG/PV UUID.
5. If root mounts but init cannot execute, inspect the executable, permissions, interpreter/dynamic loader, and required libraries. `No such file` does not always mean the executable itself is absent; the interpreter needed to run it may be missing.

If GRUB cannot read the kernel image, these Linux stages have not occurred; inspect GRUB root, paths, and filesystem support. If installed init already runs and `/srv/data` fails to mount, investigate fstab, mount units, and service dependencies instead. Identifying the stage avoids editing real-system configuration while mistakenly treating the temporary filesystem as the installed root.

## Recover while tracking which system is being changed

A working older kernel entry helps compare kernel/initramfs before and after a change. A live/rescue image supplies an independent environment when the installed root is inaccessible. If the target system is mounted at `/mnt/system`, the live image's `/etc/fstab` differs from `/mnt/system/etc/fstab`; the target's `/boot` and ESP may need separate mounts before the actual images/configuration are visible.

`chroot` changes a process's pathname root, not the running kernel. Thus `uname -r` inside a chroot still identifies the live/rescue kernel. Regenerating initramfs must target the intended installed kernel and correct `/boot` partition; successfully writing an image into a directory the bootloader never reads will not fix the next boot.

Editing a GRUB menu entry usually affects only the selected boot. Persistent repair follows the distribution's configuration mechanism; many systems generate `grub.cfg` from source files, so directly editing generated output may be undone by an update. `grub-install` is not a universal answer to root discovery errors: reaching initramfs already shows the bootloader completed significant image-loading work.

## Reason through the timeline

**1. GRUB search uses BOOT_UUID while the command line uses ROOT_UUID. Must they be made identical?** No, not with separate `/boot`. One locates image files for GRUB; the other locates Linux's `/` filesystem.

**2. The rescue shell sees a physical disk but no `/dev/mapper/system-root`. Is changing root to `/dev/sda3` correct?** Not when sda3 is a PV. A PV is not the ext4 filesystem on the LV; inspect activation and mapping.

**3. You add the driver to the installed system's module directory, but the new kernel still cannot find root. Why?** If the driver is needed to read that root, it must be built into the kernel or available in the appropriate early userspace image. A file on an unreadable root cannot load itself.

**4. From a live USB chroot, `uname -r` differs from the kernel being repaired. Does that prove chroot failed?** No. Chroot does not replace the kernel; verify the target kernel and output location instead of deriving the target blindly from uname.

**Must a file named `initrd.img` be an old-style RAM disk?** No. The name may be retained for an initramfs cpio archive; inspect the contents to identify its format.

**Must every current kernel use `switch_root` because `pivot_root(2)` cannot work from initramfs?** No. Since Linux 7.0, `nullfs` allows pivoting away from initramfs; older kernels or tools may use `switch_root` to clean up the temporary root.

## Check your understanding

**Is the bootloader the kernel?** No. The bootloader loads the kernel and transfers control to it.

**Why is an initramfs needed if the kernel is already loaded?** The kernel may need drivers or userspace logic to locate, unlock, and assemble the root filesystem.

**Does seeing the GRUB menu mean Linux is running?** No. That is still the bootloader stage.

## Read next

After handoff to the real root, the installed init (often systemd) continues as PID 1 and manages units, dependencies, and services.

## Sources and limits

Brian Ward, *How Linux Works*, 3rd ed., chapter 5, pp. 117–135; §§6.7–6.8, pp. 163–165. Figures 5-1/5-2 on p. 124 were visually inspected to check the menu, two root meanings, and image paths. Linked kernel and GRUB documentation was checked on 2026-10-27; image generation, Secure Boot, and specific menus remain distribution/version dependent. Examples reason about state rather than recording an actual reboot or recovery.

The [kernel command-line parameter reference](https://docs.kernel.org/admin-guide/kernel-parameters.html) and [systemd-fsck documentation](https://www.freedesktop.org/software/systemd/man/latest/systemd-fsck@.service.html) were checked on 2026-10-28 for `root=`, `ro`, `rw`, and filesystem-check conditions. The [journalctl 255 manual](https://www.freedesktop.org/software/systemd/man/255/journalctl.html) and [systemd-journald 261 documentation](https://www.freedesktop.org/software/systemd/man/261/systemd-journald.html) were checked on 2026-10-29 for boot-scoped log selection and journal retention.

The [kernel-command-line 262](https://www.freedesktop.org/software/systemd/man/262/kernel-command-line.html) and [systemd.special 262](https://www.freedesktop.org/software/systemd/man/262/systemd.special.html) manuals were checked on 2026-10-29 to distinguish systemd rescue parameters in the initramfs and the main system.

The initrd RAM-disk versus initramfs cpio distinction and root-switching paths were checked against the [kernel documentation for ramfs, rootfs, and initramfs](https://docs.kernel.org/filesystems/ramfs-rootfs-initramfs.html). The Linux 7.0 change making `nullfs` the immutable VFS root was checked in the [upstream commit](https://linux.googlesource.com/linux/kernel/git/torvalds/linux/%2B/313c47f4fe4d07eb2969f429a66ad331eceae1f3%5E%21/) and [Linux 7.0 pull notice](https://www.spinics.net/lists/linux-fsdevel/msg327643.html). [`pivot_root(2)`](https://man7.org/linux/man-pages/man2/pivot_root.2.html) and [`switch_root(8)`](https://www.man7.org/linux/man-pages/man8/switch_root.8.html) were compared to explain why older manual wording can disagree with newer kernel behavior.
