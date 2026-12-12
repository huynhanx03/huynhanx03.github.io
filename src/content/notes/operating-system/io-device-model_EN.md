---
title: "I/O devices: from system call to hardware"
category: "Operating System"
tags: ["io", "device", "driver", "operating system"]
description: "Follow an I/O request through the system call, kernel, driver, controller, and device."
sources:
  - title: "Linux kernel: Bus-independent device I/O"
    url: "https://docs.kernel.org/driver-api/device-io.html"
  - title: "OSTEP, chapter 36: I/O Devices"
    url: "https://pages.cs.wisc.edu/~remzi/OSTEP/file-devices.pdf"
  - title: "Linux SCSI result to block status mapping"
    url: "https://github.com/torvalds/linux/blob/master/drivers/scsi/scsi_lib.c"
  - title: "Linux block status and errno mapping"
    url: "https://github.com/torvalds/linux/blob/master/block/blk-core.c"
  - title: "Linux SG_IO result and sense-buffer handling"
    url: "https://github.com/torvalds/linux/blob/master/drivers/scsi/scsi_ioctl.c"
  - title: "Chou et al., An Empirical Study of Operating System Errors"
    url: "https://www.cs.columbia.edu/~junfeng/papers/metrics/"
  - title: "Swift et al., Improving the Reliability of Commodity Operating Systems"
    url: "https://pages.cs.wisc.edu/~swift/papers/improving-reliability.pdf"
updated: 2026-10-29
translationKey: "operating-system/io-device-model"
---

An application asks to read a file or write to a socket; it does not control the electrical signals of a disk or network card. The operating system turns a high-level request into device-specific operations through several layers: API, kernel subsystem, driver, controller, and hardware.

## Where does a read request go?

```text
application → system call → filesystem/block layer → driver
            → controller/device → completion → data returned
```

Assume a buffered read with `O_DIRECT` disabled. For a 4 KiB request at `offset`, the application calls `read(fd, buffer, 4096)`. The kernel checks the descriptor and permissions, then looks in the page cache. A cache hit can return data without touching a storage device. A miss makes the filesystem identify the blocks; the block layer may merge, queue, and dispatch the request to a driver. The driver prepares descriptors and buffers for the controller, the device reads the data, and then reports completion. The kernel finishes the path and returns the byte count or an error. If the file has fewer than 4 KiB remaining, `read` may return fewer bytes without an error.

Not every device uses the block layer: sockets go through the network stack and network driver, while USB input follows its own subsystem path. What remains common is that layers translate the application's contract into a device protocol, then propagate completion or failure back upward.

For an ordinary file request, the layers can be pictured as: POSIX `read` → filesystem → generic block interface → block layer → device-specific interface → SCSI/ATA/NVMe driver → controller. The application and filesystem do not need to know each drive's registers. The generic interface lets software use different devices without changing the application, but can collapse device-specific error codes into a generic I/O error.

## An abstraction can make an error less specific

Suppose a SCSI disk cannot read a region of data. At the device-protocol level, the failure may include **sense data**: a code identifying an error group plus information that helps diagnose it. An ordinary file interface does not have to pass that whole diagnostic record to the application. A `read()` call may return `-1` with `errno` set to `EIO`; the application knows the read failed, but cannot determine the exact device report from `EIO` alone.

That does not mean Linux discards every detail of a SCSI error. The Linux SCSI layer examines sense data when handling errors and deciding whether to retry. When translating the result to the block layer, some error classes retain distinct statuses, such as a medium error, no space, reservation conflict, or transport failure; an unclassified case may become a generic I/O error. At the ordinary block interface, such a generic status can surface as `EIO`. The mappings can be followed in the [SCSI result handler](https://github.com/torvalds/linux/blob/master/drivers/scsi/scsi_lib.c) and the [block-status/errno conversion](https://github.com/torvalds/linux/blob/master/block/blk-core.c).

A diagnostic program can use the **SG_IO** interface to send a SCSI command and receive its status and sense buffer when the device, driver, permissions, and command allow it. Linux fills the status fields and copies the sense buffer to the user-provided buffer ([SG_IO completion code](https://github.com/torvalds/linux/blob/master/drivers/scsi/scsi_ioctl.c)). The key is that **each layer has a different contract**: the file API simplifies what an application handles during everyday work, while a dedicated diagnostic tool can ask for more detail. Information may be hidden at one boundary without necessarily disappearing from the whole system.

| Caller | What it commonly receives | What it should not infer |
| --- | --- | --- |
| A program calling `read()` | A byte count, or an error such as `EIO` | `EIO` alone does not identify a bad sector or the SCSI code returned by the drive |
| A tool issuing a command through SG_IO | Command status and sense data if the path supports and permits it | Not every device or failure provides the same diagnostic record |

OSTEP's SCSI-versus-ATA/IDE example illustrates a possible cost of a generic interface: an upper layer may see only a generic read error even when the device knows more about the cause. Treat it as an example in the book's context, not a rule that every modern device or every Linux I/O path loses the same information.

## Why do drivers increase the kernel's maintenance burden?

A driver sits at the boundary between the kernel and a device: the kernel needs a stable interface, while each device has its own protocol, failure cases, and release cycle. Because drivers run with kernel privilege, an incorrectly handled fault can corrupt I/O state or affect the whole system. The number of devices and variants makes the driver portion of the codebase large, even though an individual machine only needs to load drivers for its hardware.

OSTEP cites two older studies to illustrate the scale of the problem. Chou et al. (2001) examined 21 Linux snapshots across seven years and counted only x86 architecture-specific code. In the Linux 1.0 and 2.4.1 snapshots, drivers made up about 70% of the measured code; in the intervening releases, the share fell to a little over 50%. This is a share of the source tree they measured, not the amount of code active on every machine. The same study also measured certain error types detectable by specific static checkers: for some checkers, the **error rate per checked opportunity** in drivers was about 3–7 times that of the rest of the kernel. This does not mean drivers have seven times as many bugs of every kind.

Swift, Bershad, and Levy (2003) identify drivers as a significant source of system failures and cite a contemporary figure in which drivers accounted for 85% of reported failures on Windows XP. Their paper also studies Nooks, a lightweight protection-domain approach that contains some driver faults and supports recovery. Both the Windows XP percentage and Nooks belong to early-2000s research; they are not current failure statistics or a description of today's operating-system architecture. The papers and their scope are summarized in [Chou et al.'s study](https://www.cs.columbia.edu/~junfeng/papers/metrics/) and [the Nooks study](https://pages.cs.wisc.edu/~swift/papers/improving-reliability.pdf).

The book also observes that drivers are often written by people outside the OS core-development team. Treat this as a possible organizational risk: an author may know the device well without knowing every kernel-internal rule. It is not a judgment about every driver author. The design lesson remains useful: clear interfaces, thorough error checks, review, and fault containment reduce the impact when a driver is wrong.

**Check your understanding:** if a study says drivers made up about 70% of Linux source code in some old snapshots, does that mean a Linux machine loads all those drivers while running? **No.** The ratio describes a counted source tree; each machine uses only a subset of drivers. Likewise, the 3–7× error rate applies only to selected error types and the study's measurement method, not every kernel or driver generation.

## Registers and memory-mapped I/O

Devices expose control and status registers. Some architectures use separate I/O instructions to access ports; others use **memory-mapped I/O (MMIO)**, where device registers are mapped into the memory address space. MMIO is not ordinary RAM: reads and writes can have side effects, may not be cached or speculated freely, and must follow platform ordering rules. Both access methods require appropriate privileges and architecture-specific semantics. Linux kernel drivers use accessors such as `readl()` and `writel()` for `__iomem` regions rather than dereferencing a C pointer and assuming every architecture behaves alike ([Linux device I/O](https://docs.kernel.org/driver-api/device-io.html)).

Port I/O uses dedicated instructions such as `in` and `out` to name the port being accessed. MMIO uses a device-register address as the target of ordinary CPU load/store instructions, so the instruction set does not need a separate family of I/O operations. This is a difference in how access is expressed, not evidence that MMIO is always faster: loads and stores to device regions still have special rules and may cause external side effects. As the book emphasizes, neither method wins in every case; both remain in use depending on the architecture and device.

**Check your understanding:** if a driver uses a load/store instruction to read an MMIO register, can it treat that address like ordinary RAM and conclude that this method is faster than port I/O? **No.** The CPU instruction looks like a memory access, but the address targets a device, so reads and writes still have side effects and ordering rules; syntax alone cannot rank performance.

In the textbook device model, three registers represent status, command, and data. The protocol can be read in four steps: wait until status says the device is ready; write data or parameters to the data register; write a command to start; then wait for completion and check status/error. With programmed I/O, the CPU transfers data through the data register; an interrupt changes how completion is reported but does not itself move a data block. DMA replaces that copy with a controller that can access RAM.

## A concrete example from the book: IDE ports

To make the generic model concrete, OSTEP uses an IDE drive on x86. In this example, the driver accesses **I/O ports** with the `in` and `out` instructions. This is the device in the book's example, not a register map for every drive used today.

| Port | Role in the example |
| --- | --- |
| `0x1F0` | Data: read data from the device or send data to it |
| `0x1F1` | Error: read details when status reports `ERROR` |
| `0x1F2` | Sector count: number of sectors in the request |
| `0x1F3`–`0x1F5` | The three low bytes of the logical block address (LBA) |
| `0x1F6` | Selects a drive and holds high LBA bits in the example's format |
| `0x1F7` | Write to issue a command; read to obtain status |
| `0x3F6` | Control: reset and interrupt control; in the book's figure, `E=0` enables interrupts |

The status at `0x1F7` has flags, listed from the highest bit to the lowest: `BUSY`, `READY`, `FAULT`, `SEEK`, `DRQ`, `CORR`, `IDDEX`, `ERROR`. To issue a request, the driver first waits for `BUSY=0` and `READY=1`, then writes the sector count, LBA, and drive to the parameter ports. It writes a read or write command to `0x1F7` next. For a write, the book's protocol description waits for `READY=1` and `DRQ=1` before sending data through `0x1F0`.

When status has `ERROR=1`, the driver reads port `0x1F1`. The error flags in the book's figure, also listed from the highest bit to the lowest, are `BBK`, `UNC`, `MC`, `IDNF`, `MCR`, `ABRT`, `T0NF`, and `AMNF`: bad block, uncorrectable data error, media changed, ID mark not found, media-change requested, command aborted, track 0 not found, and address mark not found. Status answers “did the request encounter an error?”; the error register adds “what kind of error did the device report?”

The following xv6 figure deliberately simplifies the sequence: the request function writes the command and then transfers a sector for a write in its PIO path, while the general protocol description says to wait for `DRQ`. The xv6 code sets the sector count to `1`, so this is a one-sector path, not a complete driver for every request size. Keep these as two levels of description in the book's example; do not merge them into a timing rule for every IDE controller. A completion may interrupt once per sector or batch notifications until the transfer ends; after the operation, the driver still checks status and reads the error register if needed.

**Check your understanding:** after an interrupt, suppose `BUSY=0` but `ERROR=1`. Should the driver mark a read buffer valid? **No.** The device is no longer busy, but the request failed; the driver must read `0x1F1`, preserve the request's error state, and report failure to the waiter. `BUSY=0` means the device has stopped executing the command, not that the data is valid.

A driver translates generic operations into the device's protocol: prepare buffers, configure commands, issue requests, and handle completion or errors. Drivers let filesystems or the network stack use consistent interfaces, though the abstraction may hide device-specific error detail. Drivers run with privilege, so a faulty driver can affect the kernel.

## Polling, interrupts, and DMA

With **polling**, the CPU repeatedly asks whether the device has finished. This is simple, but can waste cycles during a long wait. An **interrupt** lets the device notify the CPU when it needs attention; too many tiny interrupts also add overhead.

**DMA** lets a controller transfer a block between a device and memory without the CPU copying every byte. The CPU still sets up the region and buffer, enforces access rules, and handles completion. On systems where device and CPU caches are not automatically coherent, the kernel and driver must follow cache synchronization rules.

## The origins of interrupts and DMA are not fully settled

OSTEP includes a short history note and emphasizes that some attributions remain disputed. It says the UNIVAC in the early 1950s had a form of **interrupt vectoring**, without establishing the exact year; DMA's origin is often attributed either to DYSEAC or IBM SAGE; and the TX-2 is named as a possible early machine with vectored interrupts, though this is uncertain. By the mid-1950s, systems existed in which devices accessed memory directly and interrupted the CPU when done. These are historical accounts in the book, not a definitively established “first inventor” timeline.

The useful mechanism-level lesson does not depend on settling those attributions: CPUs process much faster than many devices, so the system needs to let the CPU do other work while I/O proceeds. Interrupts let a device request CPU attention; DMA lets a controller transfer data without making the CPU copy every byte.

**Check your understanding:** if we do not know exactly which machine first used DMA, can we still explain why DMA is useful? **Yes.** Its rationale comes from the CPU–device speed gap and overlapping computation with data transfer, not from the identity of the first machine.

## Buffering, caching, and queues

A buffer absorbs speed differences or groups data into blocks. A cache keeps a copy to serve repeated reads. A queue orders multiple requests and can improve device utilization. These mechanisms can change observed latency and raise the question, “Does a successful write mean the data is durable?” The completion contract of each layer matters.

## Summary

- I/O passes through an API or kernel subsystem, driver, controller, and device.
- The page cache can satisfy a file read without device access.
- A driver handles the device protocol; I/O registers have rules unlike ordinary RAM.
- OSTEP's IDE port map makes one protocol concrete, but belongs only to its x86 example.
- The file interface may return a generic error while a device layer or diagnostic path retains more detail.
- Drivers enlarge the device-specific codebase; historical study results must stay within their measured scope.
- Polling, interrupts, and DMA are ways to coordinate I/O completion.
- The origins of interrupts and DMA remain disputed; their rationale comes from the CPU–device speed gap.
- Buffers, caches, and queues affect both performance and observable behavior.

## Check your understanding

**Does every `read()` access the disk directly?** No. The data may already be cached.

**Does DMA mean the CPU plays no part in I/O?** No. The CPU and driver still set up and handle the request.

**If `read()` returns `EIO`, do we know the device's exact cause?** No. `EIO` says the I/O operation failed; deeper diagnosis requires logs and an appropriate interface or tool. For a SCSI device, SG_IO can expose status and sense data when the path supports it.

**Are interrupts always more efficient than polling?** No. The trade-off depends on request frequency and wait duration.

**Does a file cache miss mean the kernel definitely issued a disk read?** Not yet. Another storage cache may satisfy the data, or the request may fail before reaching the device.

## Read next

Disks have their own latency and request scheduling behavior; next, look at HDD and SSD models.
