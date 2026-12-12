---
title: "Rescue Mode, Emergency Mode, and Boot Targets"
category: "Operating System"
tags: ["linux", "systemd", "boot"]
description: "Choose a recovery target, trace a boot failure, and distinguish a temporary change from the default boot configuration."
updated: 2026-10-29
sources:
  - title: "systemd.special (systemd 262)"
    url: "https://www.freedesktop.org/software/systemd/man/262/systemd.special.html"
  - title: "systemd kernel command line (systemd 262)"
    url: "https://www.freedesktop.org/software/systemd/man/262/kernel-command-line.html"
  - title: "systemctl (systemd 262)"
    url: "https://www.freedesktop.org/software/systemd/man/262/systemctl.html"
translationKey: "operating-system/linux-boot-targets-rescue-emergency"
---

When a machine cannot reach its login screen, first ask which boot stage failed. If firmware or the bootloader has not reached the kernel, systemd cannot help yet. If the initramfs cannot find the root filesystem, the failure is in early boot. Targets such as `rescue.target` and `emergency.target` choose a userspace recovery level only after the system's systemd manager is running. Reaching a shell therefore does not prove that the root filesystem or other mounts are ready.

## A target is a state to reach, not a daemon

In systemd, a target mainly groups units and dependencies so the manager can bring the machine to a state. `default.target` is an alias for the default target, commonly `multi-user.target` or `graphical.target`; it is not a single daemon.

| Target | What systemd tries to start | Useful for | Limit |
| --- | --- | --- | --- |
| `multi-user.target` | A multi-user state without a graphical login | Servers or machines that need background services but no desktop | The exact units depend on the distribution and installed configuration |
| `graphical.target` | `multi-user.target` plus graphical-login units | Machines that need a display manager or desktop | It does not mean every graphical application is running |
| `rescue.target` | The base system, system mounts, basic services, and a rescue shell | Repairing configuration when most filesystems can still be mounted | A failed required mount can block the path to the target; it does not start all normal services |
| `emergency.target` | A shell on the main console; it pulls in no other services or mounts | A minimal environment for inspecting or repairing a boot failure | The root filesystem may be read-only or read-write depending on the boot path; normal tools/data may be unavailable |

`emergency.target` is still managed by systemd; it is not a kernel panic or the same as `init=/bin/sh`. `rescue.target` is the closest systemd counterpart to the book's single-user mode; in System V init, that mode is usually runlevel 1. The book's `-s` example is an init argument, not a universal kernel option. A root password may be required to enter a single-user shell, depending on the distribution and its policy. Numeric aliases and recovery details vary, so check the distribution's documentation for a specific procedure.

## Choose a temporary target or change the default

To try a target once, edit the kernel line in the GRUB menu for that boot and pass `systemd.unit=rescue.target` or `systemd.unit=emergency.target`. The option without the `rd.` prefix is for systemd in the main system; `rd.systemd.unit=...` is for systemd inside the initramfs. The latter applies only if the distribution's initramfs uses systemd. A systemd parameter cannot repair a firmware, kernel-loading, or earlier failure before the corresponding manager starts.

After the main systemd manager is running, `systemctl isolate rescue.target` changes the current boot's state. Isolate starts the target and its dependencies, then stops other units that are not retained; this can close the desktop or the terminal/management session you are using. Use it only from a suitable console or a management path that will remain available.

`systemctl get-default` reports the target currently linked from `default.target`. `systemctl set-default multi-user.target` changes that alias, affecting later boots; it does not repair a filesystem or automatically change the current session. Do not change the default just to test a one-time recovery.

## Trace the failure from its evidence

If the main systemd manager is running, begin with read-only evidence:

```sh
cat /proc/cmdline
systemctl --failed
journalctl -b -p err
```

`/proc/cmdline` shows the boot parameters the machine actually received. Failed units and the current boot's journal help distinguish a mount, service, device, or dependency failure; one failed unit does not by itself prove it is the root cause. Inspect the relevant unit and the messages immediately before the first error.

For example, the machine stops after an optional `/data` drive was removed. If the log says the `/data` mount cannot find its UUID, trace that UUID in `/etc/fstab`, then determine whether the drive is truly absent or the configuration is stale. Do not add `nofail` merely to hide the warning: it may let the machine continue while applications run without the expected data mounted. If `/data` is required, fix the cause rather than masking the mount failure.

Before writing system files, confirm that the shell is operating on the intended root filesystem and check whether it is mounted read-only or read-write. systemd does not remount root according to one universal rule when entering `emergency.target`; the state depends on how the machine got there and on its boot parameters. If a read-write remount is necessary, do it deliberately and only after confirming the device/UUID and an appropriate backup. Changing the default target cannot fix a wrong UUID, an absent device, or filesystem damage.

## When a live recovery system is the better choice

A recovery target belongs to the installed system. A live or dedicated rescue image boots a separate Linux environment, which is often the better place to check a damaged filesystem, reset an account password, repair critical files such as `/etc/fstab` or `/etc/passwd`, or restore a backup. The book notes that a single-user shell may lack networking, a graphical environment, or even a correctly configured terminal; the available tools also depend on the image.

For filesystem repair, first identify the installed partition and make sure it is unmounted before running the filesystem-specific checker. Do not run a checker or repair tool against a mounted filesystem; the supported procedure depends on the filesystem and tool. For a password or configuration repair, verify that you are editing the installed root rather than the live image's own files; disk encryption and account policy still apply. Use the distribution's recovery instructions for the exact commands. A live image is a separate environment, not another name for `rescue.target`.

## Check your understanding

**GRUB has not loaded the kernel. Can `systemd.unit=emergency.target` fix that?** No. systemd is not running yet, so it cannot process its option.

**Is root always read-only in `emergency.target`?** No. Its state depends on the boot path and mount parameters.

**You only want to try rescue once. Should you edit the boot menu or use `set-default`?** Edit the menu for that boot; `set-default` changes the default for later boots.

**Does `systemctl isolate rescue.target` only add a shell?** No. It also stops units outside the new state and may disconnect the current session.

**The installed system reaches systemd, but a service configuration is wrong. The root filesystem cannot be mounted at all. Which recovery path is more suitable?** Try a recovery target for the first case if its dependencies are available; boot a live/rescue image for the second so the installed filesystem can be inspected from outside it.

## Further reading

See [the path from the kernel to initramfs](../linux-kernel-boot-and-initramfs/), [the Linux boot process](../linux-boot-process/), [service state and dependencies](../systemd-units-and-boot/), and [investigating failed services](../linux-service-troubleshooting/) to connect symptoms to the correct stage.
