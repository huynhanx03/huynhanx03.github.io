---
title: "systemd: units, dependencies, and boot order"
category: "Operating System"
tags: ["linux", "systemd", "init", "services"]
description: "Understand units and the dependency graph, distinguish wants/requires from ordering, and use systemctl safely."
updated: 2026-10-29
translationKey: "operating-system/systemd-units-and-boot"
---

systemd is a common system manager on Linux and often runs as PID 1. It starts services, monitors processes, and manages many resources represented by **units**. Not every Linux system uses systemd, so identify the active init system before running commands.

## Init starts user space

The kernel initializes the foundations it needs and then starts the first user-space program. On a full Linux system, that program usually keeps PID 1 and brings up the remaining services. With an initramfs, early user space may begin with `/init`; it finds and mounts the real root filesystem, then hands control to the installed system's init. The [kernel boot and initramfs note](/en/notes/operating-system/linux-kernel-boot-and-initramfs/) follows that handoff.

To show how the system grows, the book gives a rough progression: init; foundational services such as device and log management; network configuration; higher-level services such as scheduling and printing; then login prompts, graphical sessions, and applications. This is a conceptual map, not a required schedule. systemd can start independent units in parallel and activate more units when events occur.

Init systems differ partly because a sequential script chain creates practical limits:

| Limitation of sequential startup | Mechanism that helps | Remaining limit |
| --- | --- | --- |
| Independent branches still wait for each other when a dispatcher runs one script at a time. | A dependency graph allows units that do not depend on each other to start in parallel. | CPU or I/O contention can still slow boot; parallelism alone does not guarantee a faster result. |
| A script may know only a recorded PID or have to find a process with a service-specific tool. | systemd tracks a service's process group through a cgroup instead of relying on one PID alone. | The correct cgroup and unit state still matter; one PID disappearing does not describe the entire service lifecycle. |
| Scripts repeat common process checks, stop, and start logic. | Unit files describe intent and the manager applies shared lifecycle rules. | A wrong unit can still declare the wrong ordering or permissions. |
| Many services start at boot even when nothing needs them yet. | Sockets, timers, and some event sources can activate a unit on demand. | The trigger and service must be configured together; a unit type alone does not create an activation path. |

The book mentions several init families, including System V init, Upstart, runit, Android's init, and BSD init. Each has its own configuration and supervision model; this note focuses on systemd and uses System V for comparison later.

## Identify the active init

Do not infer which init is running just because the `systemctl` command or a configuration directory exists. On Linux, inspect PID 1 in the current environment:

```sh
ps -p 1 -o pid=,comm=,args=
readlink /proc/1/exe
```

`ps` reads the process list from the mounted procfs; when procfs reflects the current PID namespace, it shows that namespace's process with PID 1. `/proc/1/exe` links to the executed program when access is permitted. In a container with its own PID namespace and matching procfs, this is the container's PID 1, not the host's PID 1. Directories such as `/usr/lib/systemd`, `/etc/systemd`, `/etc/init`, or a file such as `/etc/inittab` are clues about configuration on disk, but their presence does not prove that the corresponding manager currently controls the machine.

## A unit is not just a service

A unit can represent a service, mount, socket, device, timer, target, or another kind of resource. A unit file declares the desired configuration; runtime state indicates whether the unit is active, failed, or waiting.

`systemctl status ssh.service` shows a service's state; `systemctl list-units` lists loaded units. Service names vary by distribution: for example, the SSH service may be called `ssh` or `sshd`.

### systemd also includes daemons and helper programs

PID 1 coordinates units, but it does not perform every system task itself. The systemd project also includes separate daemons and helpers; they run as their own processes/units, each with a specific responsibility. Section 6.3.8 of the book names four examples:

| Component | Responsibility | Boundary to remember |
| --- | --- | --- |
| `systemd-udevd` | Receives device events from the kernel and applies matching udev rules. | It handles userspace events and rules; device drivers and the device data path belong to other layers. See [Linux devices](/en/notes/operating-system/linux-devices-udev/). |
| `systemd-journald` | Collects kernel logs, messages through syslog/native APIs, and service stdout/stderr; stores structured journal records. | Logs may be temporary under `/run` or kept under `/var`, depending on configuration. See [reading and managing logs](/en/notes/operating-system/linux-journal-logging-rotation/). |
| `systemd-resolved` | Provides local name resolution, DNS caching, and capabilities such as DNSSEC, LLMNR, or mDNS when configured. | This component is optional; applications use it only when NSS, an API, or the DNS stub routes requests to it. See [Linux name resolution](/en/notes/network/linux-name-resolution/). |
| `systemd-fsck` | Places filesystem checks in the appropriate boot unit and at the appropriate time according to mount configuration. | It invokes a checker for each filesystem type; that checker understands the on-disk structure and decides whether checking or repair is needed. See [filesystem checking and recovery](/en/notes/operating-system/backup-restore-and-filesystem-checks/). |

For example, a boot message that `fsck` is running does not mean PID 1 is reading an ext4 bitmap or journal. systemd coordinates the check; `e2fsck` understands the ext filesystem format. Similarly, `systemd-resolved` may answer a name query, but it does not replace the network driver or guarantee a working path to a DNS server. Separating components helps locate the layer to inspect instead of treating every boot, log, or network problem as a failure in one unit.

## Dependencies differ from ordering

In a unit file, `Wants=` and `Requires=` express dependency relationships with different levels of coupling; `After=` and `Before=` set start and stop ordering. Having a dependency does not automatically mean that one unit starts first: the appropriate ordering must also be declared.

systemd builds a dependency graph and can start independent branches in parallel. This can make boot faster than a sequence of scripts, but a failure in one unit does not necessarily stop the whole machine if the dependency relationship does not require it.

The structure is a graph, not necessarily a tree: two units can need the same mount or background service, so their branches meet at one dependency. If several dependency paths pull in the same unit, it remains one unit in the manager rather than a new copy for each path. You can export relationships for Graphviz:

```sh
systemd-analyze dot 'my-app*' | dot -Tsvg > units.svg
```

This command requires Graphviz's `dot` program and helps inspect the part of the graph matching the pattern; the full system graph may be very large. By default, the output includes both dependency and ordering relationships, so read the edge legend before deciding whether one unit pulls in another or merely has to start before it.

### Make a resource available early so units can start in parallel

Figure 6-2 in the book shows a sequential startup: Service E provides Resource R; Services A, B, and C all need R but do not depend on one another. The system must wait for E to finish starting, then start A, B, and C in sequence, even though each service may have work to do before it actually needs R.

Figure 6-3 separates the resource interface into an auxiliary Unit R. systemd can make R available quickly while starting E, A, B, and C. Once E has initialized, it takes over R. This lets A, B, and C begin earlier; they only need to wait when they require the resource represented by R. A socket unit is one example of a resource interface that can be opened before its service; the exact handoff depends on the unit type and application, as the [socket activation note](../systemd-service-dependencies-and-timers/) explains.

`R` in the figure is an explanatory model, not a generic unit type or a configuration that can be copied for every service. Overlapping startup also does not guarantee a faster boot: many units competing for CPU or I/O can temporarily slow the machine. Keep “the resource interface is available” separate from “the service providing the resource has finished initializing.”

## Targets describe system states

A target groups units to reach a system state such as multi-user or graphical. A target may pull in services and mounts; `default.target` identifies the state normally requested during boot. Names and configuration vary by distribution, so check `systemctl get-default` before changing the default.

Enable or disable changes automatic startup through symlinks and dependencies; start or stop changes the current state. `enable` does not necessarily start a unit immediately, and `start` does not necessarily enable it for the next reboot.

## System V runlevels select a group of services

Before systemd, many Linux systems used **System V init** as PID 1. Instead of describing the machine with a unit graph, this model selected a runlevel: a number representing the group of services and processes to run. The exact meaning of each level varies by distribution. Commonly, level 0 shuts down, level 1 enters single-user maintenance, level 5 starts a graphical system, and level 6 reboots. Distributions commonly define levels 2–4 for themselves.

`/etc/inittab` tells init what to run. A line has the form `id:runlevels:action:process`; for example, `id:3:initdefault:` selects level 3 as the default. `sysinit` runs early initialization, `wait` runs a command once and waits for it to finish, `respawn` starts a process again after it exits, and `ctrlaltdel` associates a command with the corresponding key sequence. This is System V init syntax; systems using systemd generally do not use `/etc/inittab` to define boot.

When entering a level, a dispatcher such as `rc 3` selects links in a directory such as `/etc/rc3.d/`. These links commonly point to shared scripts under `/etc/init.d/`, so each runlevel can select a set of actions without copying the scripts. A link named `S20network` calls its target script with the `start` argument; `K20network` calls it with `stop`. The `S` or `K` selects the action, while the number helps order calls. The dispatcher commonly stops services that do not belong in the new level and starts those that do; the exact order and dispatcher script depend on the distribution.

A helper such as `run-parts` can run eligible programs from a directory. Accepted filenames, executable permissions, and ordering depend on how the distribution configures the helper, so the command name alone does not guarantee identical behavior across systems.

On a system still running System V init, `telinit 5` requests a transition to level 5, and `telinit q` asks init to reread `/etc/inittab`. These commands and effects apply only when the active init supports that protocol.

systemd does not use runlevels as its main boot model. A target can group many units, and systemd can keep several targets active at once. In systemd 262, the kernel-command-line documentation still lists three numeric shortcuts: `1` requests `rescue.target`, `3` requests `multi-user.target`, and `5` requests `graphical.target`. These are short ways to select a target at boot; they do not mean that the system is running the full System V runlevel model.

Version boundaries matter. systemd 253 still included `systemd-sysv-generator`, which created wrapper units for `/etc/init.d/` scripts and translated some ordering from LSB headers into dependencies; those units ran after `basic.target`, not during early boot. Starting with systemd 260, upstream removed System V service-script support and that generator. Do not assume an old script will run under systemd just because `systemctl` is present; check the installed version and configuration. New services should use native unit files and an appropriate target.

## Safe administration

Before changing a unit, read `systemctl cat`, check `status`, inspect the journal, and understand its dependencies. After editing a drop-in or unit file, run `daemon-reload`; restarting a service can interrupt connections. Keep console access or a rollback plan when changing a remote network service.

Service sandboxing and resource controls can limit privileges, but a unit file declaring these controls does not guarantee every command inside it is safe. Production environments need review of the user, capabilities, writable paths, secret handling, and restart policy.

## Terminal login and shutdown

On a machine with a text console, `getty.target` groups configured terminal login services. A unit such as `getty@tty2.service` is an instance for terminal `tty2`; inspect it with `systemctl status getty@tty2.service`. This is a terminal login unit, separate from an ordinary application service.

To power off or reboot, send a request to the manager with `systemctl poweroff` or `systemctl reboot`. This starts a multi-stage process; the command does not cut power immediately:

| Stage | Component | What happens |
| --- | --- | --- |
| 1. Accept the request | `systemctl` and the system manager | The manager selects `poweroff.target` or `reboot.target`. Unit dependencies determine what must stop and the relative ordering of stop jobs. |
| 2. Stop services | system manager and each unit | systemd first sends a stop signal, normally `SIGTERM`. If a process remains past `TimeoutStopSec=`, systemd usually sends `SIGKILL`; `KillMode=` determines which processes in the unit's cgroup are affected. Units can configure these policies. |
| 3. Finish storage shutdown | `systemd-shutdown` | A special unit such as `systemd-poweroff.service` transfers PID 1 to the final shutdown binary. It tries to unmount remaining filesystems or at least remount them read-only, disable swap, detach storage devices, and terminate remaining processes. |
| 4. Change machine state | kernel | After userspace finishes, it asks the kernel to halt, power off, or reboot. These are distinct outcomes: poweroff asks the machine to turn off, while halt may only stop the CPU or operating system, depending on hardware. |

The book's generic shutdown sequence is: warn users and prevent new logins; ask processes to exit with `SIGTERM` and then `SIGKILL` if needed; prepare files and unmount filesystems other than the root; remount the root filesystem read-only; flush pending writes; then ask the kernel to halt, power off, or reboot. This is a conceptual sequence, not a claim that every init system implements each step identically. In particular, `SIGKILL` gives a process no chance to run a cleanup handler. An orderly shutdown also cannot guarantee that every application write has reached durable storage.

The `shutdown` command can schedule an action and notify logged-in users. For example, `shutdown -r +10` requests a reboot in ten minutes; `shutdown -c` cancels a pending schedule. In systemd 262, a scheduled shutdown creates `/run/nologin` five minutes before the action to prevent new logins. The book describes `/etc/nologin`; current systemd uses `/run/nologin`.

## Summary

- systemd manages units and is PID 1 on many distributions.
- systemd includes the PID 1 manager and separate daemons/helpers such as udevd, journald, resolved, and fsck; each component has a different job.
- Units represent services, mounts, timers, sockets, and other resources.
- Dependencies (`Wants`/`Requires`) differ from ordering (`After`/`Before`).
- Targets group units to describe a boot state; `default.target` is the default destination. A resource unit can let other services start early while its main provider continues initializing.
- System V runlevels select services through `inittab` and `S`/`K` links; levels 2–4 vary by distribution, while level 5 is commonly graphical.
- systemd 262 retains boot shortcuts `1`, `3`, and `5`; systemd 260 removed the System V service-script translator.
- Targets can be active together; they are not mutually exclusive runlevels.
- Enable differs from start: one configures boot behavior, the other current state.
- `systemctl poweroff` and `reboot` ask the manager to stop units through their dependencies before changing system state.
- Shutdown has an orderly userspace phase and a final kernel transition; a stop timeout may end with `SIGKILL`, which cannot run application cleanup code.
- Read unit files, logs, and dependencies before restarting or changing configuration.

## Check your understanding

**A container with its own PID namespace and matching procfs shows `my-app` for `ps -p 1`. Does that mean the host's init is also `my-app`?** No. That result identifies PID 1 in that environment; inspect from the host or a namespace with visibility into the host to identify the host init.

**Both `api.service` and `worker.service` declare `Requires=shared.mount` but neither has `After=shared.mount`. Does that guarantee both wait for the mount to finish?** No. Both dependencies pull the same `shared.mount` into the graph, but `Requires=` does not add ordering; use `After=` if a service must start after the mount.

**Does `After=network.target` automatically pull in the network?** No. Ordering alone does not create a dependency.

**Does `systemctl enable app` always launch the app immediately?** Not necessarily; use `start` to change its current state.

**Can restarting a remote service be risky?** Yes, especially for network services; prepare a way to recover.

**Does an orderly shutdown guarantee that every application write is durable?** No. The application must finish and flush important changes; unit stop ordering cannot make data that was never written survive a power loss.

**A service is still running after `SIGTERM` during poweroff. What may happen next?** After `TimeoutStopSec=`, systemd usually sends `SIGKILL` according to `KillMode=` and the unit's kill settings. The process cannot run a cleanup handler after `SIGKILL`, so important writes must finish before that deadline.

**If one script is named `S20network` and another is `S80app`, what does the number tell us?** A System V-style dispatcher uses the numbers to order calls, so it normally calls the second script after the first. That only describes call order; it does not prove that the network service is ready to accept connections. With systemd, dependency and ordering are also separate relationships.

**In Figure 6-3, Unit A is `Started` while Unit E is still `Starting`. Does that prove A can use every function of E?** No. R provides an early interface so A can begin independent work; E still has to initialize and take over the resource. If A needs a function only E provides, A still needs an appropriate readiness check.

**If systemd-fsck reports a boot-time error, which program understands the filesystem structure and checks its metadata?** The checker for that format, such as `e2fsck` for ext. systemd-fsck coordinates when to invoke it; it does not implement every filesystem's checking algorithm.

## Read next

A service runs under a particular user and set of permissions. The next note covers accounts, groups, permissions, and authentication.

## Sources and scope

Brian Ward, *How Linux Works*, 3rd ed., §§6.1–6.6 and 6.7–6.8, Figures 6-1–6-3, pp. 137–165. Current roles of [udevd](https://www.freedesktop.org/software/systemd/man/latest/systemd-udevd.service.html), [journald](https://www.freedesktop.org/software/systemd/man/latest/systemd-journald.service.html), [resolved](https://www.freedesktop.org/software/systemd/man/latest/systemd-resolved.service.html), [fsck](https://www.freedesktop.org/software/systemd/man/latest/systemd-fsck@.service.html), [shutdown](https://www.freedesktop.org/software/systemd/man/latest/shutdown.html), [shutdown targets](https://www.freedesktop.org/software/systemd/man/latest/systemd.special.html), [final shutdown](https://www.freedesktop.org/software/systemd/man/latest/systemd-shutdown.html), and [process kill policy](https://www.freedesktop.org/software/systemd/man/latest/systemd.kill.html), along with dependency-graph generation in [systemd-analyze 262](https://www.freedesktop.org/software/systemd/man/262/systemd-analyze.html), were checked against systemd documentation. Process identification uses [`ps(1)`](https://man7.org/linux/man-pages/man1/ps.1.html) and [`/proc/PID/exe`](https://man7.org/linux/man-pages/man5/proc_pid_exe.5.html); process visibility was checked against [PID namespaces(7)](https://man7.org/linux/man-pages/man7/pid_namespaces.7.html). Version differences were checked against [systemd-sysv-generator 253](https://www.freedesktop.org/software/systemd/man/253/systemd-sysv-generator.html), [systemd 260 release notes](https://github.com/systemd/systemd/releases/tag/v260), [runlevel 255](https://www.freedesktop.org/software/systemd/man/255/runlevel.html), [systemd init 262](https://www.freedesktop.org/software/systemd/man/262/init.html), [systemd.special 262](https://www.freedesktop.org/software/systemd/man/262/systemd.special.html), [systemd.service 262](https://www.freedesktop.org/software/systemd/man/262/systemd.service.html), [systemd.kill 262](https://www.freedesktop.org/software/systemd/man/262/systemd.kill.html), and [systemctl 262](https://www.freedesktop.org/software/systemd/man/262/systemctl.html). Unit names, runlevel assignments, and configuration details can vary by distribution.
