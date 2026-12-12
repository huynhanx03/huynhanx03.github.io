---
title: "Linux devices: /dev, sysfs, and udev"
category: "Operating System"
tags: ["linux", "devices", "udev", "kernel"]
description: "Distinguish device nodes from physical devices, explore sysfs, and learn how udev responds to device events."
updated: 2026-10-29
translationKey: "operating-system/linux-devices-udev"
---

In Linux, many devices appear as paths under `/dev`, but a file there is not the hardware itself. A device node is a typed interface through which the kernel routes operations to the corresponding driver. `/dev` shows where a program can make a request; `/sys` shows how the kernel describes the device and its relationships.

## Device files and major/minor numbers

A device node has a device type and major/minor numbers. These help the kernel route operations to a driver interface and device object; do not treat them as a globally unique serial number or a complete explanation of every modern device. Names such as `/dev/sda` or `/dev/nvme0n1` are common conventions, but do not guarantee every machine uses the same name or order.

In the traditional device-number model, the **major** selects a registered device-number range; the **minor** selects a device or endpoint within that range. Linux supports dynamic major allocation, so do not infer a device from a filename or memorize a fixed number. A node is a pathname for a registered pair of numbers, not the device itself.

### `mknod` creates a node, not hardware

For a device node, the syntax is `mknod PATH b|c MAJOR MINOR`; a FIFO uses `mknod PATH p` without major/minor numbers. The command creates a special filesystem entry. It does not discover hardware, load a driver, or verify that the number pair belongs to the device you intend to use. On Linux, creating a device node commonly requires `CAP_MKNOD`.

A safe example for understanding the numbers is `mknod /tmp/null-copy c 1 3`: on Linux, `1:3` is the `/dev/null` interface, so the new node is only another name for the same pseudo-device; it does not create a new “null device.” Remove the test node when finished. Do not copy the book's `/dev/sda1` example with `8 1` to another machine: device numbers depend on the system and driver, and writing to the wrong block node can affect real data.

On an ordinary Linux system, you rarely need to create nodes manually: `devtmpfs` provides basic nodes when the kernel discovers devices, then udev applies permission policy and creates stable symlinks. `mknod` is useful for understanding the link between a pathname and device numbers, or in a minimal boot/recovery environment after the pair has been verified.

Some devices have more stable names through UUIDs, serial numbers, or udev-created symlinks. An administration script should not assume a USB drive is always `/dev/sdb`; discovery order may change.

Not every device has a node under `/dev`: a network card is commonly used through the socket interface and an interface name such as `eth0` or `enp3s0`, rather than opened as `/dev/...`. Thus, `/dev` is one part of the Linux device interface, not a complete list of all hardware.

When reading `ls -l /dev/...`, the first character gives the entry type: `b` block device, `c` character device, `p` named pipe/FIFO, and `s` socket. FIFOs and sockets are IPC endpoints, not hardware.

### Character and block devices

A character device commonly provides a byte stream or specialized operations; terminals and serial ports are examples. A block device provides block/sector-based storage access by region, such as a disk or some flash devices. This classifies kernel interfaces; it does not mean a physical device can do only one kind of work. Not every device has a node: a network card commonly uses a network interface and socket APIs.

Three pseudo-devices show that a node can have behavior other than storing an ordinary file:

- `/dev/null`: reads return EOF; writes are discarded.
- `/dev/zero`: reads return zero bytes; writes are discarded.
- `/dev/full`: reads return zero bytes; writes fail with “no space left on device,” which is useful for testing disk-full handling.

`dd` copies data in blocks. `if=` selects the input, `of=` the output, `bs=` the block size, `count=` limits the number of blocks, and `skip=` skips input blocks. A safe example creates a test file from `/dev/zero`:

```sh
dd if=/dev/zero of=sample.bin bs=1024 count=1
```

Using `of=` on an existing file may truncate it before writing. The same command with `of=/dev/sdX` could overwrite device data; verify the exact destination and never experiment on a real disk.

### Physical terminals, virtual terminals, and pseudoterminals

The kernel provides a unified terminal interface. A virtual terminal such as `/dev/tty1` is associated with a virtual console; a pseudoterminal such as `/dev/pts/0` emulates a terminal in software, commonly for a graphical terminal window or SSH. `/dev/tty` refers to the current process's controlling terminal, if it has one. A background process may have no controlling terminal.

A **PTY** is not the terminal window itself. It is a pair of character-device endpoints connected in both directions: `master` and `slave`. On Linux, opening `/dev/ptmx` allocates a master; its corresponding slave appears under `/dev/pts/N`. `/dev/pts` is a dedicated filesystem provided by the kernel. The terminal emulator holds the master, while a shell or interactive program uses the slave as an ordinary terminal. The program can therefore read and write through a terminal interface without being directly connected to a physical keyboard or display.

Follow one command being typed:

1. The terminal emulator turns the `h`, `i`, and `Enter` key presses into bytes and writes them to the master.
2. The kernel's terminal interface processes those bytes according to `termios` settings. With **canonical mode** (`ICANON`) enabled, input is normally held until a newline is available to a `read` on the slave; with echo enabled, characters are sent back for the terminal emulator to display.
3. The shell writes its prompt or output to the slave. The terminal emulator reads those bytes from the master and renders them on screen.

`ISIG` is independent of `ICANON`. When `ISIG` is enabled, the configured interrupt character—usually Ctrl-C—is interpreted as a signal request, and `SIGINT` is sent to the terminal's foreground process group, the group the shell has placed in the foreground. When `ISIG` is disabled, the program may receive the control character as data and handle it itself. Ctrl-C is therefore not simply a byte that the shell must always read; the terminal driver and its settings determine this behavior.

Serial ports commonly appear as `/dev/ttyS*`, `/dev/ttyUSB*`, or `/dev/ttyACM*`. They are still terminal devices, but need appropriate baud rate, flow control, and access permissions; exact names depend on the device and system.

## sysfs represents devices and relationships

`/sys` is a virtual filesystem provided by the kernel that exposes device, driver, bus, and parent-child attributes. It lets tools discover state without directly reading hardware registers. Its contents may vary by kernel and driver.

The long path under `/sys/devices` shows where a device sits in the device model; `/dev/sda` is a node for requesting I/O. These names answer different questions. Symlinks such as `/sys/block` lead to objects in the `devices` tree. Use `udevadm info --query=all --name=/dev/sda` to connect a node to its sysfs path, attributes, and identifying symlinks.

Common names include `/dev/sda` and partition `/dev/sda1`; NVMe such as `/dev/nvme0n1` and `/dev/nvme0n1p1`; optical media such as `/dev/sr0`; serial ports such as `/dev/ttyS0`, `/dev/ttyUSB0`, or `/dev/ttyACM0`; and device mapper such as `/dev/dm-0` plus a clearer name under `/dev/mapper/`. These are naming patterns, not a guarantee of identical topology. For persistent configuration, look up a UUID or an identifying symlink such as `/dev/disk/by-id` rather than assuming one disk is always `sda`.

## udev handles hotplug

When a device is discovered or its state changes, the kernel sends a `uevent`. `devtmpfs` helps the kernel create basic nodes promptly, including early in boot. The userspace `systemd-udevd` daemon receives the event, reads sysfs attributes, evaluates rules, sets permissions/tags, and creates extra symlinks such as `/dev/disk/by-id/...`; other tools may receive a notification to mount or present the device to a user. A node can therefore exist before all userspace policy has finished.

Rules are processed in order and may match the kernel name, subsystem, driver, sysfs attributes, or event properties. In udev syntax, `==` and `!=` are conditions; `=` assigns a value; `+=` appends one; and `:=` makes an assignment final under the current rule processing. A matching rule may add properties or symlinks used by later rules. Rule paths differ by version/distribution and commonly include system-installed and local configuration files.

Watch events and their processing with `udevadm monitor --kernel --udev --property`; inspect attributes and links with `udevadm info --query=all --name=/dev/...`. If a node exists but a stable name does not, inspect events and rules instead of creating a duplicate node in haste. Keep rules short; do not run mounts or long network operations directly in a udev event handler. Confirm commands and configuration paths for the distribution in use.

## Access permissions

A device node has an owner, group, and mode like other files. Permissions determine whether a user can open the device, while device-specific rules and desktop policy may change access per session. Do not run raw-device write commands before confirming the exact target; writing to the wrong device can destroy partitions or data.

## Summary

- `/dev` contains nodes for communicating with drivers, not ordinary data files.
- Major/minor numbers route operations; device names can change with discovery order.
- `/sys` exposes kernel device attributes and topology.
- `devtmpfs` provides basic nodes; udev handles userspace events, applies rules, and creates additional links.
- A PTY connects a terminal emulator's master to the slave used by an application; `/dev/ptmx` allocates the master and `/dev/pts/N` is its corresponding slave.
- Device-node permissions and raw writes require careful checking.
- `/dev`, sysfs, and udev are related but serve different roles: interface, device model, and event policy.

## Check your understanding

**Is `/dev/sda` always the first internal drive?** No. Device order can change.

**Does a device node contain all device data?** No. It is an interface to the driver/kernel.

**Is `/sys` an ordinary directory whose files are written to disk?** No. Most of it is a virtual-filesystem interface to the kernel.

**Why does reading `/dev/zero` produce zero bytes indefinitely while reading `/dev/null` returns EOF?** They are different pseudo-device interfaces with kernel-defined behavior, even though both discard written bytes.

**Why can Ctrl-C send `SIGINT` to a foreground command without the shell reading the Ctrl-C byte?** With `ISIG` enabled, the terminal driver recognizes the interrupt character and signals the terminal's foreground process group. With `ISIG` disabled, the program may receive the character as data.

**Does `udevadm monitor` show only one event when a USB device is plugged in?** No. The kernel and udev may report several events for child devices or interfaces of one physical device.

## Read next

Devices and drivers are initialized during boot; next, follow the path from firmware to kernel.

## Sources

- Brian Ward, *How Linux Works*, 3rd ed., Chapter 3, pp. 47–61; terminal subsection, pp. 53–54: device nodes, sysfs, `dd`, device names, `devtmpfs`, uevents, and the terminal interface.
- Linux [`mknod(1)`](https://man7.org/linux/man-pages/man1/mknod.1.html), [`mknod(2)`](https://man7.org/linux/man-pages/man2/mknod.2.html), [allocated device numbers](https://docs.kernel.org/admin-guide/devices.html), [`null(4)`](https://man7.org/linux/man-pages/man4/null.4.html), [`full(4)`](https://man7.org/linux/man-pages/man4/full.4.html), systemd [`udev(7)`](https://www.freedesktop.org/software/systemd/man/latest/udev.html), [kernel device model](https://docs.kernel.org/driver-api/driver-model/overview.html).
- Linux man-pages [`pty(7)`](https://man7.org/linux/man-pages/man7/pty.7.html), [`pts(4)`](https://man7.org/linux/man-pages/man4/pts.4.html), and [`termios(3)`](https://man7.org/linux/man-pages/man3/termios.3.html): master/slave pairs, `/dev/ptmx`, `/dev/pts`, canonical mode, echo, and terminal signals.
