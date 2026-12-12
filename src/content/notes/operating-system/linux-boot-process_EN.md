---
title: "Linux Boot: From Firmware to the Kernel"
category: "Operating System"
tags: ["linux", "boot", "uefi", "kernel"]
description: "Trace firmware, the bootloader, kernel, initramfs, and PID 1 as Linux starts."
updated: 2026-10-29
translationKey: "operating-system/linux-boot-process"
---

Linux does not run immediately when a machine powers on. Firmware initializes hardware and finds a boot program; a bootloader loads the kernel; the kernel initializes subsystems and finds the root filesystem; finally, the init program starts userspace services.

## Firmware and bootloader

On current PCs and servers, UEFI commonly initializes the platform. If Secure Boot is enabled, firmware verifies signatures according to its configured trust policy as boot components load, then hands control to the selected UEFI application.

The **UEFI Boot Manager** uses NVRAM variables such as `BootOrder` and `Boot####` to select a device path and start a UEFI application. An entry often points to an `.efi` file on the EFI System Partition, but the full device path and selected loader depend on the machine's configuration. The selected OS loader prepares and starts the Linux kernel.

The bootloader is not the kernel. It prepares the environment for the kernel to start but does not manage user processes after the system is running. Its menu can hold multiple kernels and parameter sets, let you edit a command temporarily, or hand off to another operating system. The loader must find the kernel image before Linux drivers can take over disk access.

### Why does a bootloader need its own way to read storage?

The Linux kernel needs a driver to read storage, but that driver cannot run until the kernel has been loaded into memory. The bootloader resolves this circular dependency using the firmware's initial access path and its own read support. On UEFI, firmware can open a boot file through the file/block protocols supported by the platform; after GRUB starts, GRUB filesystem modules help it find the kernel and initramfs. This is firmware or GRUB code, not a Linux driver. GRUB usually needs to read boot data; it does not replace the full drivers the kernel uses after startup.

In the PC model described by the book, firmware lets the bootloader read blocks using **LBA** (*Logical Block Addressing*): each block is named by a logical number, so the bootloader does not have to control the drive's hardware details itself. The book notes that this path is simple but slower than the kernel's own drivers. Treat that as a comparison within the book's model, not a universal performance claim about every current firmware and device.

Assume the ESP uses FAT and `/boot` is ext4:

| Stage | Who reads the data? | What must happen |
| --- | --- | --- |
| UEFI firmware | The firmware's file protocol | Read the GRUB `.efi` application from the ESP. EFI firmware standardizes support for a FAT-based filesystem; that does not mean it can read every Linux filesystem. |
| GRUB bootloader | A GRUB filesystem module | Read `/boot/vmlinuz` and initramfs from ext4. GRUB's `ext2` module supports ext2, ext3, and ext4; it is separate from Linux's ext4 driver. |
| Kernel and initramfs | Built-in Linux drivers or drivers supplied in initramfs | Once the kernel is running, these drivers take over I/O and help locate the real root filesystem. |

This trace assumes GRUB has the needed module and the files are at the stated paths. If the kernel is on a filesystem the bootloader cannot read, Linux having a driver for that filesystem does not help at this stage: the kernel is not running yet.

GRUB has its own way of naming and addressing devices. `root` in GRUB configuration may indicate where GRUB finds the kernel file, while the Linux `root=` parameter specifies the filesystem the kernel must mount as `/`. These are different concepts despite sharing the word `root`. GRUB is one possible OS loader; the firmware interface and loader can differ by platform and distribution.

### Linux boot paths on UEFI

The list in §5.4.2 of the book contains several names, but they do not all do the same job. Put each one at the right layer to choose a boot path and diagnose failures accurately:

| Component | What does it do? | What to know |
| --- | --- | --- |
| **GRUB** | A general-purpose OS loader: it can select a kernel, parameters, initramfs, or another operating system. | It can run on BIOS or UEFI. GRUB has its own code for reading filesystems and loading the files the kernel needs; this is separate from Linux drivers. |
| **systemd-boot** | A small UEFI boot manager that displays a menu and selects a boot entry. | It supports UEFI only. Entries, kernels, initrds, and EFI images generally need to be on the ESP or XBOOTLDR. To execute a Linux kernel directly as an EFI image, the kernel must be built with `CONFIG_EFI_STUB`. |
| **EFI stub** | A component built with the kernel that lets UEFI firmware execute it as an EFI program. | This lets firmware start the kernel without a conventional EFI bootloader. It does not provide a multi-entry menu like systemd-boot; parameters and initramfs must be supplied through a path supported by the firmware, kernel, and boot configuration. |
| **coreboot** | Firmware that initializes hardware and then transfers control to a payload. | It is not a boot manager at the same layer as GRUB or systemd-boot. The payload determines how to find and start the operating system; it could be GRUB, a UEFI environment, or a setup with the kernel embedded directly. |

The book also lists LILO and ELILO, SYSLINUX, LOADLIN, and efilinux. Each name represents a different use or platform: ELILO targets UEFI, SYSLINUX can be configured for several filesystem types, LOADLIN starts a kernel from MS-DOS, and efilinux was written as a reference model for UEFI bootloaders. This summarizes the book's inventory; when choosing a boot path to study or operate on a current machine, first identify whether the firmware is BIOS or UEFI, which component can read the kernel's location, and which layer needs to provide the menu or operating-system selection.

The book gives three reasons to choose another bootloader: simpler configuration, speed, or a specialized feature. These are case-specific goals, not a conclusion that one bootloader is always faster or a better fit for every system.

Many distributions generate `grub.cfg` from other configuration files and scripts; direct edits to a generated file may be overwritten. Use the distribution's configuration workflow and regenerate it according to documentation for the running version.

## An EFI file and a boot entry are separate

UEFI stores boot choices in NVRAM. `BootOrder` gives the order firmware tries; each `Boot####` entry contains a device path to a device and UEFI file; `BootCurrent` identifies the option used for this boot. Thus, finding `GRUBX64.EFI` on the ESP does not prove that firmware has an entry pointing to it. An entry can also remain while its path is no longer valid.

The ESP is a FAT filesystem that firmware can read. On disk, a loader commonly lives under `EFI/<vendor>/`, such as a directory for an operating-system vendor or system manufacturer. Several loaders can coexist on one ESP; the Boot Manager still needs an option pointing to a particular file. Directories and files are filesystem structure, while `Boot####` is an option stored in NVRAM.

From a running Linux system, `efibootmgr -v` reads the entries, order, and detailed paths; `lsblk -f` and `findmnt` help locate the mounted ESP. If a bootloader needs to be installed or repaired, follow the distribution's procedure: placing an EFI file on the ESP and creating an NVRAM entry are independent steps, and the distribution's tools/packages determine the supported way to do them.

## BIOS and MBR: GRUB starts in stages

A BIOS-based machine does not open an `.efi` file as UEFI does. The BIOS reads the disk's first boot sector (usually 512 bytes) and runs a small piece of GRUB. That piece cannot understand filesystems; during installation, GRUB records where the next image begins so it can load `core.img`. The core image provides the basic facilities GRUB needs to start reading disks, filesystems, and configuration. GRUB can then load additional modules, display its menu, and read `grub.cfg`.

With an MBR partition table, `core.img` is commonly embedded in the gap between the MBR and the first partition. That gap is outside filesystems and partitions, so other software may overwrite it. On a GPT disk booted with BIOS, GRUB can instead use a dedicated **BIOS Boot Partition** for this image. It holds GRUB code; it is not an ESP or a `/boot` filesystem, so do not format it or store ordinary files there. GNU GRUB describes the `boot.img` → first core-image sector → rest of `core.img` sequence in its [image documentation](https://www.gnu.org/software/grub/manual/grub/html_node/Images.html), and where the core image is placed in its [BIOS installation documentation](https://www.gnu.org/software/grub/manual/grub/html_node/BIOS-installation.html).

BIOS can also start `core.img` as a file in an ordinary filesystem. The first-sector bootstrap cannot read filesystems, so GRUB installation records a list of the file's disk blocks for the bootstrap to read directly. If a filesystem feature or a filesystem check/repair tool moves the file to different blocks, that list no longer points to the core image and GRUB may stop before it can read its configuration. This fallback also requires the `/boot` filesystem to be on the same disk the BIOS boots from; otherwise the bootstrap would have to guess BIOS drive numbers. GNU GRUB treats this as a fragile method and [recommends embedding or using a dedicated BIOS Boot Partition](https://www.gnu.org/software/grub/manual/grub/html_node/BIOS-installation.html) when possible. UEFI differs because firmware has a filesystem access path for opening an `.efi` file; it does not need a BIOS bootstrap block list.

The first stage differs: BIOS runs boot code from a disk sector, while UEFI reads an `.efi` application as a file from the ESP. Both paths still need a loader to find configuration, load the kernel, and transfer control. A GPT disk can therefore boot through BIOS, and a BIOS Boot Partition cannot replace an ESP on a UEFI system.

### Trace one GRUB startup

The book's nine steps can be read as a sequence of handoffs. GRUB's filenames and image layout differ between BIOS and UEFI, but the diagnostic question stays the same: which stage ran, and what did the next stage receive?

| Stage | What just happened | What does that tell us? |
| --- | --- | --- |
| 1. Firmware initializes the machine | Firmware initializes hardware, then selects a device or boot option according to its order. | On UEFI, inspect `BootOrder` and `Boot####`; on BIOS, identify which disk is tried first. |
| 2. Boot code begins executing | BIOS runs the bootstrap in the boot sector; UEFI opens an `.efi` application through its device path. | The two firmware paths enter the bootloader with different kinds of input. |
| 3. The rest of GRUB is loaded | On BIOS, the bootstrap finds and loads the core image; on UEFI, firmware can run the GRUB image as an EFI file. | Reaching a GRUB prompt or menu shows that firmware handed off to part of GRUB; it does not prove the kernel has run. |
| 4. GRUB initializes read support | The core and required modules let GRUB access disks, filesystems, and configuration. | A filesystem-read failure here belongs to GRUB's read path; Linux drivers cannot help because the kernel has not received control. |
| 5. GRUB finds its configuration | GRUB identifies the configuration location and reads `grub.cfg`. | The configuration can be on a different partition or path from the loader image. |
| 6. The menu waits for a choice | GRUB displays entries; a user may select one or edit it temporarily. | A menu edit applies to that boot attempt unless the source configuration is changed and regenerated. |
| 7. The selected configuration runs | After a selection or timeout, GRUB interprets the commands in the entry. | Seeing a menu does not mean the selected entry ran successfully. |
| 8. Required files and modules are loaded | GRUB may load more modules, the kernel, and an initramfs from locations it can read. | A missing module or wrong path can stop startup before kernel logs appear. |
| 9. Control passes to the kernel | GRUB's boot commands start the kernel with the selected parameters; an initramfs is passed when the configuration uses one. | Once kernel logs appear, investigate the command line, drivers, initramfs, and discovery of the real root. |

For example, firmware may select the right entry and display the GRUB menu, yet no kernel log appears after Linux is selected. We know firmware ran GRUB, but we do not yet know that GRUB read the right configuration, found the kernel, or handed control over successfully. If kernel logs appear and the machine then cannot find root, the failure is after the kernel handoff; inspect `root=`, drivers, and initramfs before changing NVRAM or reinstalling GRUB.

## How does GRUB find and generate its boot configuration?

In the GRUB menu, pressing `e` usually lets you edit the selected entry for one boot attempt; that change does not automatically become persistent configuration. At a GRUB prompt, `ls` can list disks, partitions, or filesystem contents; `ls -l` can show a UUID if GRUB can read that filesystem. A name such as `(hd0,msdos1)` depends on how GRUB sees the devices, so searching by UUID can avoid guessing the wrong disk. `set` shows current GRUB variables; `$root` and `$prefix` help trace where it looks for boot files and its supporting files/configuration.

This example shows how to inspect a filesystem before changing configuration. Device names and `BOOT_UUID` are placeholders; these commands only search and list:

```text
grub> ls
(hd0) (hd0,gpt1) (hd0,gpt2)
grub> search --fs-uuid --set=root BOOT_UUID
grub> echo $root
hd0,gpt2
grub> ls ($root)/
```

The `grub.cfg` file usually contains commands GRUB will read at boot, such as `search`, `insmod`, `linux`, and `initrd`. On many distributions, `grub-mkconfig` builds this file from distribution settings and menu-generation scripts while Linux is running; GRUB does not run the `/etc/grub.d` shell scripts at boot. These are separate stages: a userspace tool creates configuration, then GRUB interprets it on a later boot. Command names, paths, and ways to add menu entries vary by distribution; edit the distribution's source configuration and use its documented command to regenerate the file. GNU GRUB documents [simple configuration handling](https://www.gnu.org/software/grub/manual/grub/html_node/Simple-configuration.html) and [the command that generates `grub.cfg`](https://www.gnu.org/software/grub/manual/grub/html_node/Invoking-grub_002dmkconfig.html).

Regenerating `grub.cfg` is different from installing GRUB onto a boot device. A configuration update changes the commands/menu GRUB reads; installing the loader can place boot images elsewhere or update firmware information. Installation also depends on whether the machine boots through BIOS or UEFI, its architecture, the target disk, the target system's `/boot`, and—for UEFI—the ESP mount point. When repairing an external disk from a live system, paths must refer to the system on that target disk, not the live system's `/boot`. When the machine cannot reach the kernel, first identify which partition and `grub.cfg` GRUB is reading; do not assume the loader must be reinstalled.

## Secure Boot authenticates each stage

When Secure Boot is enabled, firmware checks a UEFI application before starting it. Under UEFI image-validation policy, the `db` database contains allowed signatures or hashes; `dbx` contains forbidden or revoked signatures/hashes. An image that does not match `db`, or is blocked by `dbx`, is not started; firmware may try the next boot option. Platforms may add their own policy, so details depend on the device and distribution.

`PK` and `KEK` govern who may change trust configuration; they are not the list of images to run. `PK` establishes the platform owner's relationship with the firmware, while `KEK` authorizes updates to signature databases such as `db` and `dbx`. Keep two questions separate: who can change the trust store, and which images the current trust store allows.

After firmware authenticates the first loader, a distribution can authenticate later stages with embedded or separately enrolled keys. A common path is firmware → `shim` → distribution GRUB → signed kernel → signed kernel modules. Packaging and keys differ by distribution; for example, RHEL 10 describes `shim` authenticating GRUB and the kernel, followed by the kernel checking modules against its keyrings. A “Security Violation” can therefore arise at several stages, not only in firmware.

Secure Boot validates part of the code-loading path at boot; it does not encrypt a filesystem, protect data at rest, or prove that signed software has no bugs. If you build a kernel or module, learn the distribution's signing policy and enroll or provide the key in the trust store checked by the relevant stage.

You can disable Secure Boot in firmware to experiment with a self-built bootloader that is not trusted yet. The trade-off is that firmware no longer checks signatures on that boot path. The book warns that this can make a Windows dual-boot stop working. For current machines, do not read that as a rule for every Windows installation: Microsoft says the Windows 11 upgrade requirement is UEFI firmware that is Secure Boot-capable; its support page also allows temporarily disabling Secure Boot to resolve some issues and recommends turning it back on afterward. So “the machine supports Secure Boot,” “Secure Boot is enabled now,” and “the operating system or device-management policy requires it” are different facts. Actual behavior also depends on the machine's firmware and boot configuration.

## Chainload another operating-system loader

Chainloading means GRUB transfers control to another bootloader instead of loading that operating system's kernel itself. The target must match the boot path: on UEFI, GRUB loads another `.efi` application, usually from the ESP; on BIOS/MBR, GRUB can load boot code from a partition's first sector, for example with `chainloader +1`. The next loader reads its own configuration and continues the operating-system startup. These paths do not use the same target format.

For the UEFI path, chainloading still loads a UEFI image and must satisfy Secure Boot's trust policy; it does not bypass signature checks. For BIOS/MBR, investigate whether the target partition has boot code and whether GRUB is reading the intended disk and partition. When diagnosing a failure, identify the firmware path and target loader type first, then inspect the corresponding `.efi` file or boot sector.

## Kernel and initial RAM filesystem

The kernel initializes memory, CPUs, interrupts, drivers, and required subsystems. To find the root filesystem, it may need modules or tools not present on the initial root disk. **initramfs** provides a temporary filesystem in RAM with drivers and scripts to discover devices, unlock encryption or assemble RAID/LVM if configured, and then switch to the real filesystem.

If the kernel cannot find the root device, the cause may be a boot parameter, driver, UUID, initramfs, or storage configuration. Console messages often identify the last successful step.

The current kernel command line is in `/proc/cmdline`. `journalctl -k` shows kernel logs from the current boot; `journalctl -k -b -1` often shows the previous boot if persistent journaling is enabled. Without systemd-journald, `dmesg` or a distribution's kernel log may provide similar information.

## PID 1 and userspace

If initramfs contains `/init`, the kernel runs it as PID 1 in the temporary environment. After finding and mounting the real root, it can switch root and `exec` the system init while retaining PID 1. Without an initramfs `/init`, the kernel can mount root and start init directly. On many modern distributions the final init is systemd; others may use a different init. PID 1 then starts services and manages their lifecycle. See the [kernel initramfs documentation](https://docs.kernel.org/filesystems/ramfs-rootfs-initramfs.html).

If init cannot start or exits unexpectedly, the system may stop at an emergency shell or kernel panic, depending on the failure. PID 1 has special responsibilities, so its signal and cleanup behavior has specific rules.

## Investigating a boot failure

1. Determine whether the failure happened before or after the bootloader started the kernel.
2. Record the kernel message and command line.
3. Check the root device, UUID, driver, and initramfs.
4. If userspace starts, inspect init or unit state and the journal.
5. Change one reversible factor at a time; avoid changing partitions or the bootloader without a copy of the configuration.

Boot has several layers; a “black screen” does not identify which one failed. Distributions and firmware differ, so specific repair steps should be based on logs and the machine's layout.

### Use the symptom to locate the boot stage

Suppose firmware shows the GRUB menu, the kernel begins printing messages, and the machine then stops at an initramfs shell while waiting for the root device. This tells us the bootloader handed control to the kernel and early userspace started; it does not show that the real root filesystem was found or mounted. If the shell is indeed from initramfs, its temporary `/init` may be PID 1 while the installed system's init has not yet run. Do not immediately blame a systemd service or reinstall GRUB.

From that shell, read `/proc/cmdline` to see which root this boot is looking for. Then check whether the device appeared and whether the initramfs image has the driver or tools needed to unlock or assemble LUKS/LVM storage. A wrong UUID and an undiscovered device are different failures. Rescue images also differ in which tools they include. The [kernel, initramfs, and handoff to the real root](/en/notes/operating-system/linux-kernel-boot-and-initramfs/) note follows these branches in more detail.

**Check yourself:** does seeing an initramfs shell after kernel messages prove that `/sbin/init` on the real root has run? **No.** The kernel may have started the temporary `/init` in initramfs as PID 1, but it still has to find and mount the real root before handing off to the installed system's init.

## Summary

- Firmware selects and starts the bootloader.
- The bootloader loads the kernel with parameters and may provide an initramfs.
- The kernel initializes drivers and subsystems; initramfs helps find and mount root.
- The kernel starts PID 1 to bring up userspace.
- Diagnose boot failures layer by layer, from firmware through init.

## Check your understanding

**Does GRUB manage services after Linux finishes booting?** No; it is a bootloader.

**Is initramfs the permanent root filesystem?** Usually not; it is a temporary environment that helps boot to the real root.

**Is PID 1 always systemd?** No; it depends on the system.

**Is the UEFI Boot Manager the Linux bootloader or kernel?** No. It is a firmware component that selects and loads UEFI drivers/applications; an OS loader may receive control next and then load the kernel.

**Are systemd-boot and the EFI stub two names for the same bootloader?** No. systemd-boot is a boot manager that displays a menu and selects an entry; the EFI stub is part of the kernel that lets UEFI firmware start the kernel as an EFI image.

**Does coreboot necessarily replace GRUB's job of reading the kernel from disk?** No. coreboot primarily initializes hardware and runs a payload; the payload determines how boot media is read.

**Does an `.efi` file still on the ESP prove why it is missing from the firmware menu?** No. An NVRAM entry or boot order may not point to that file.

**Does enabled Secure Boot mean data on disk is encrypted?** No. Secure Boot checks code loading against a trust policy; data encryption is separate.

**A machine reports UEFI and Secure Boot capability, but Secure Boot State is Off. Does that alone prove Windows 11 cannot boot?** No. Capability and the current setting are different facts. Off means the firmware is not applying that check now; it does not by itself determine whether every Windows configuration can boot.

**Linux has an ext4 driver, but GRUB has no module to read ext4; the kernel is on an ext4 `/boot`. Can the kernel read its own file?** No. GRUB must read and load the kernel first; Linux's ext4 driver runs only after the kernel starts. Put the file where the loader can read it or provide the appropriate loader module.

**If the filesystem moves the blocks of a `core.img` file on a BIOS boot path, will the bootstrap find the file again?** No. The bootstrap uses the block list recorded at installation; it does not read the filesystem to look up the filename again. The old list may point to the wrong blocks, which is why GNU GRUB treats this installation method as fragile and prefers embedding or a dedicated BIOS Boot Partition.

**Does chainloading bypass Secure Boot on UEFI?** No. The next UEFI image still has to meet the firmware or later-stage trust policy.

## Further reading

On a system using systemd, see how PID 1 manages units and service ordering in the next note.

## Sources

- *How Linux Works*, 3rd ed., §§5.8.1–5.8.3 (printed pp. 132–135), for GRUB's multistage boot, the nine firmware-to-kernel handoffs, embedding area, and BIOS Boot Partition.
- The [GNU GRUB 2.14 manual: simple configuration](https://www.gnu.org/software/grub/manual/grub/html_node/Simple-configuration.html), [grub-mkconfig](https://www.gnu.org/software/grub/manual/grub/html_node/Invoking-grub_002dmkconfig.html), and [GRUB installation](https://www.gnu.org/software/grub/manual/grub/html_node/Installation.html) describe source settings, generating `grub.cfg`, and installing the loader.
- *Inside the Machine*, Chapter 2, “Excursus: Booting Up” (print p. 34; PDF p. 56), introduces the handoff from platform startup to an OS loader; this note follows the UEFI Boot Manager path used on current PCs and servers.
- [UEFI Specification 2.11: Boot Manager](https://uefi.org/specs/UEFI/2.11/03_Boot_Manager.html) describes the Boot Manager, `BootOrder`, `Boot####`, and `BootCurrent`; [UEFI Specification 2.11: Secure Boot and Driver Signing](https://uefi.org/specs/UEFI/2.11/32_Secure_Boot_and_Driver_Signing.html) describes `PK`, `KEK`, `db`/`dbx`, and image validation.
- *How Linux Works*, 3rd ed., §5.6 (print pp. 130–131), discusses signed loaders, a `shim` chain, and the trade-off of disabling Secure Boot. Microsoft's current [Windows 11 and Secure Boot guidance](https://support.microsoft.com/en-us/windows/security/devicesecurity/windows-11-and-secure-boot) distinguishes capability from the enabled state and describes temporary disabling.
- *How Linux Works*, 3rd ed., §5.4 (print pp. 121–122), explains why a bootloader needs storage/filesystem access before the kernel has drivers. [UEFI Specification 2.11: Boot Manager](https://uefi.org/specs/UEFI/2.11/03_Boot_Manager.html) and [Media Access protocols](https://uefi.org/specs/UEFI/2.11/13_Protocols_Media_Access.html) describe firmware file/block access; the [GNU GRUB 2.14 `ext2` module](https://www.gnu.org/software/grub/manual/grub/html_node/ext2_005fmodule.html) documents ext2/3/4 support.
- *How Linux Works*, 3rd ed., §5.4.2 (print p. 123; PDF p. 149), lists GRUB, LILO/ELILO, SYSLINUX, LOADLIN, systemd-boot, coreboot, the EFI stub, and efilinux; this section retains the functions stated by the book while distinguishing a loader, boot manager, kernel component, and firmware. Current documentation for [systemd-boot](https://www.freedesktop.org/software/systemd/man/latest/systemd-boot.html), the [Linux EFI boot stub](https://docs.kernel.org/admin-guide/efi-stub.html), and the [coreboot FAQ](https://doc.coreboot.org/getting_started/faq.html) confirms the limits and layer boundaries described above.
- [UEFI Specification 2.11: System Partition and Directory Structure](https://uefi.org/specs/UEFI/2.11/13_Protocols_Media_Access.html) describes the FAT filesystem and `EFI` directory on a system partition.
- The [efibootmgr README](https://github.com/rhboot/efibootmgr/blob/main/README.md) describes viewing Boot Manager settings from Linux. The [GNU GRUB 2.14 manual: chainloader](https://www.gnu.org/software/grub/manual/grub/html_node/chainloader.html), [GRUB images](https://www.gnu.org/software/grub/manual/grub/html_node/Images.html), and [BIOS installation](https://www.gnu.org/software/grub/manual/grub/html_node/BIOS-installation.html) describe control transfer, bootstrap images, core-image placement, and why using a filesystem file located by a block list is a fragile fallback; [RHEL 10 Secure Boot documentation](https://docs.redhat.com/en/documentation/red_hat/enterprise_linux/10/html/managing_monitoring_and_updating_the_kernel/signing-a-kernel-and-modules-for-secure-boot) is one distribution-specific implementation, not a rule for every Linux system.
