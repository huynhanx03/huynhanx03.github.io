---
title: "systemd Targets, Timers, and Scheduled Jobs"
category: "Operating System"
tags: ["linux", "systemd", "cron"]
description: "Understand targets as dependency groupings, distinguish timer types, and trace why a scheduled job did not run."
updated: 2026-10-30
translationKey: "operating-system/systemd-targets-timers-and-scheduling"
---

systemd manages a machine through **units**: services, mounts, sockets, devices, timers, and other types. A unit is not necessarily a process. A service commonly represents work or a daemon; a target is a point that groups units and the relationships needed to reach a system state.

## A target groups a state; it does not run a program

multi-user.target commonly groups services needed for a multi-user machine; graphical.target also pulls in the graphical interface. Their role is similar to runlevels in older init systems, but they are not the same fixed set of numbered states.

Three common relationships mean different things:

- Wants= asks systemd to add another unit to the transaction, but failure of the wanted unit does not necessarily fail the target.
- Requires= creates a stronger dependency; the result when a required unit fails or stops also depends on the unit type and configured ordering.
- After= only orders units if both are already in the transaction; by itself it does not start the other unit.

For example, setting After=network-online.target does not pull in network-online.target. To express both a dependency and ordering, configure Wants=network-online.target and After=network-online.target; even then, the online target reflects what the network manager reports, not proof that a specific Internet endpoint is reachable.

systemctl get-default reports the default target for boot. systemctl list-dependencies graphical.target helps trace the units it pulls in. The systemctl isolate command changes the running system state, so do not use it as a read-only way to explore a target.

## Calendar timers and elapsed-time timers

A timer unit activates another unit, commonly a service with the same basename. For example, report.timer usually activates report.service; Unit= can select another destination. A oneshot service suits a task that runs and then exits.

OnCalendar= sets a wall-clock schedule, such as 09:00 on weekdays. OnBootSec= and OnUnitActiveSec= set times relative to boot or the previous activation; they do not depend on a time zone. AccuracySec= gives systemd a time window in which to coalesce wakeups and save power, so the configured time is not always the exact execution time down to the second.

Persistent=true applies only to timers using OnCalendar=. systemd stores the time the service was last activated; when the timer starts again, it activates the service to catch up if at least one calendar event was missed while the machine was off. Multiple missed events do not become multiple service instances. Because a job may run again after an interruption, make it idempotent: running it again should not corrupt or duplicate state.

If the service is still active when the timer elapses, the timer does not automatically create another concurrent instance of that service. If every missed event must be processed exactly once, a timer alone is not a substitute for a durable work queue or journal.

## Example of a scheduled task

Suppose report.service is a oneshot service that generates a report, and report.timer activates it on weekday mornings. The timer unit can contain the main settings below:

    [Timer]
    OnCalendar=Mon..Fri *-*-* 09:00:00
    Persistent=true
    AccuracySec=1min

    [Install]
    WantedBy=timers.target

The service still needs its own unit file, a suitable User=, a valid absolute ExecStart= path, and a working directory if the program needs one. A timer does not inherit the PATH, environment variables, current directory, or permissions of the open terminal. That is why a command may work by hand but fail when scheduled as a service.

## Cron and systemd timers serve different needs

Cron is convenient for a simple command schedule. A systemd timer activates a unit, so it can use dependencies, resource limits, sandboxing, service state, and systemd logs. A timer does not guarantee that a task succeeds; check its result, exit status, and last run.

Do not treat network-online as an end-to-end application check. If a task depends on a specific server, the service should retry with a limit, use a clear timeout, and log when the endpoint is not ready.

## Trace a timer that did not run

1. systemctl list-timers --all shows whether the timer is loaded and its previous and next run times.
2. systemctl status report.timer report.service shows unit state and the latest errors.
3. journalctl -u report.service shows stdout, stderr, and service-manager messages.
4. systemd-analyze calendar 'Mon..Fri *-*-* 09:00:00' helps interpret a calendar expression.
5. Check the time zone, system clock, permissions, absolute paths, working directory, environment, and whether the previous run is still active.

## Check your understanding

**Is a target a background process?** No. It groups units and dependencies to represent a state.

**Does After=network-online.target start network-online.target?** No. After only sets ordering; add a dependency to pull the unit into the transaction.

**Does Persistent=true replay every calendar occurrence missed while a laptop was off?** No. For a calendar timer, it triggers one catch-up activation if an occurrence was missed.

**Does a timer run at exactly the second specified by OnCalendar=?** Not necessarily. AccuracySec= and system clock state can shift the actual time.

+**Reasoning exercise:** A laptop is off for three days and misses three runs of a timer with OnCalendar= and Persistent=true. Does the service run three catch-up times after boot? What if that catch-up run is still active when the next calendar time arrives?

**Answer:** No. Persistent=true requests one catch-up activation when at least one calendar run was missed; it does not recreate each missed occurrence. If the service is still active at the next expiry, the timer does not start a concurrent instance of that same service. Work that must process every interval needs its own durable queue or event history.

## Further reading

- [systemd Units, Boot, and Dependencies](../systemd-units-and-boot/) explains unit graphs and boot ordering.
- [systemd Services, Dependencies, and Timers](../systemd-service-dependencies-and-timers/) follows service lifecycles.
- [Shell and Service Environments](../environment-login-shell-profile/) explains why PATH in a terminal differs from a system service environment.

## References

- [systemd.timer(5)](https://www.man7.org/linux/man-pages/man5/systemd.timer.5.html), OnCalendar, monotonic timers, Persistent, and AccuracySec.
- [systemd.target(5)](https://www.man7.org/linux/man-pages/man5/systemd.target.5.html) and [systemd.unit(5)](https://www.man7.org/linux/man-pages/man5/systemd.unit.5.html), targets, Wants, Requires, and After.
- [systemd.special(7)](https://www.man7.org/linux/man-pages/man7/systemd.special.7.html), special targets such as timers.target and network-online.target.
- [systemd-analyze(1)](https://www.man7.org/linux/man-pages/man1/systemd-analyze.1.html), checking calendar expressions.
