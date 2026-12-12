---
title: "Troubleshooting Linux Services: State, Logs, and Dependencies"
category: "Operating System"
tags: ["linux", "systemd", "troubleshooting", "services"]
description: "Use systemctl and journalctl in order to diagnose a failed service instead of repeatedly restarting it."
updated: 2026-10-29
translationKey: "operating-system/linux-service-troubleshooting"
---

When a service does not work, repeatedly restarting it may hide the cause or disrupt the system further. Investigate in order: confirm its state, read its configuration, inspect logs around the failure, check dependencies, and reproduce one change at a time.

## Step 1: state and configuration

```sh
systemctl status example.service
systemctl cat example.service
systemctl list-dependencies example.service
```

The unit name is an example. `status` provides recent state and PID; `cat` shows the original file and drop-ins; the dependency list can reveal required mounts, networks, or credentials.

`failed` is a state, not a cause. Exit code, signal, timeout, or dependency failure narrows the diagnosis.

## Step 2: logs for the right time window

```sh
journalctl -u example.service --since "10 minutes ago"
```

Read the lines before and after the error, not only the last line. If a service writes its own log file, check permissions, rotation, and filesystem capacity. Logs may contain secrets or user data; filter sensitive information before sharing them.

## Step 3: verify the runtime environment

A service commonly has a different user, working directory, environment, and PATH from an interactive shell. Check the executable, configuration files, permissions, occupied ports, resource limits, and secret mounts. Do not fix a permissions problem by running the service as root if the real issue is incorrect access.

## Restart and rollback

After changing a unit file, reload the manager; then restart or reload the application as appropriate. A restart may interrupt connections or in-flight requests. For a remotely accessed service, keep a console or rollback path before changing network or authentication settings.

Record the starting state and the change. If a new problem appears, restore the previous configuration and analyze separately rather than stacking unclear changes.

## Separate three kinds of state before making a change

A unit raises at least three independent questions: did the manager load a valid definition, is it active/failed/inactive, and is it enabled for a future boot? `enabled` does not prove a process is running; `disabled` does not prevent manual startup or activation by another unit. `masked` goes further than disabling and blocks ordinary activation. A `static` unit lacking applicable enable information can still be activated through dependencies.

```sh
systemctl show example.service -p LoadState -p ActiveState -p SubState \
    -p UnitFileState -p Result -p ExecMainCode -p ExecMainStatus
```

These are inspection commands, not output observed on the machine. `status` is useful for people; `show` requests specific properties instead of inferring behavior from “enabled.” Read `Result`, status, and journal together: failure to execute a program differs from an application that ran and returned an error.

## Use a dependency timeline to test the diagnosis

Suppose `report.service` needs a local database, `example-db.service`. Consider this illustrative `[Unit]` section:

```ini
[Unit]
Requires=example-db.service
After=example-db.service
```

`Requires=` pulls the database into the start transaction; `After=` orders the jobs when both exist. `After=` alone does not start the database. `Requires=` alone does not make the report wait for database startup to finish. `Wants=` provides a weaker activation relationship, useful when the report can continue despite dependency failure.

These directives describe different relationships; do not read them as alternate ways to say “run after the database”:

| Directive | Effect on startup | What it does not guarantee |
| --- | --- | --- |
| `Wants=db.service` | Pulls the database into the same transaction as a weak dependency. | A database startup failure does not necessarily prevent the report from starting. |
| `Requires=db.service` | Pulls the database in as a strong dependency. Together with `After=`, a database startup failure prevents the report from starting in that transaction. If the database is explicitly stopped or restarted, systemd also stops or restarts the dependent unit. | It does not check whether the database remains healthy or can still accept queries after becoming active. |
| `Requisite=db.service` | Lets the report start only if the database is already active when checked. | It does not start the database; it is usually combined with `After=` to define ordering. |
| `Conflicts=maintenance.service` | The two units should not be active together; requesting one to start also requests that the conflicting unit stop. | It does not order the stop and start by itself. If the same transaction requires both units, a job may fail. |
| `After=` / `Before=` | Orders startup when both units have jobs; shutdown order is reversed. | It does not pull the other unit into the transaction. |

So if the report must pull in the database and wait for its startup boundary, `Requires=` with `After=` expresses that intent. If the report can operate in a degraded mode while the database is absent, `Wants=` is often closer to the requirement. If another component must start the database first, `Requisite=` expresses that precondition without starting the database itself.

The predicted timeline is: t0 request report startup; t1 manager creates the database job; t2 database startup finishes according to its `Type=`; t3 the report starts. If database activation fails, `Requires=` with `After=` prevents report startup in this situation. However, t2 is a boundary systemd understands, not necessarily the point at which the application accepts queries: `Type=simple` may complete startup before the database opens its socket. An application supporting `Type=notify` can announce readiness; alternatively the client needs readiness checks and bounded retries. A network target does not promise continuous access to a remote database either.

Thus an ordered dependency graph can still produce connection errors. A fixed sleep makes success depend on machine speed; identify an event that actually establishes readiness. `Requires=` is not a health monitor continuously testing queries. [systemd.unit 262](https://www.freedesktop.org/software/systemd/man/262/systemd.unit.html) separates activation from ordering.

`ConditionPathExists=` adds a case that can be confusing: a false condition skips only that unit. If `report.service` has `Wants=db.service`, the database job may still run even though the condition skipped the report. Inspect each unit's state and the journal for the same transaction to see what actually ran.

## Enabling creates a link for a target to pull in

The `[Install]` section is not a command that systemd runs every time it reads a unit during boot. It tells `systemctl enable` which links to create. For example:

```ini
[Install]
WantedBy=multi-user.target
```

`systemctl enable report.service` creates a link under `multi-user.target.wants/`; when that target starts, the dependency link pulls the report into the transaction. `enable` does not start the service immediately, while `enable --now` creates the link and also requests startup in the current session. Likewise, `disable` removes the enable link but does not mean that an already running process is stopped; `disable --now` requests both operations. The exact link location depends on whether the unit is system-wide or per-user.

## What is being reloaded, and which state changes?

Suppose an administrator changes `WorkingDirectory=` in a service drop-in. The sequence is: write the file; run `systemctl daemon-reload` so the manager rereads unit definitions and recalculates dependencies; then restart the service so a new process receives the setting. A running process does not change directory just because daemon-reload finishes.

`systemctl reload example.service` asks the application to reload its configuration using a supported mechanism such as `ExecReload=`. It does not replace daemon-reload for reading unit files. `enable` primarily establishes links described by `[Install]`; enabling is not required before directly starting a unit, and ordinary enable does not start it immediately. `enable --now` combines those intentions. Diagnosis requires knowing which operation actually occurred. [systemctl 262](https://www.freedesktop.org/software/systemd/man/262/systemctl.html) documents these distinct commands.

## No remaining process does not necessarily mean failure

A `Type=oneshot` service performs a task and exits. `RemainAfterExit=no` is the default, so the unit returns to inactive when its command finishes; with `RemainAfterExit=yes`, systemd keeps it in `active (exited)` even though no process remains. That state records a completed task; it neither keeps a program alive nor proves an external service is still healthy. Inspect these properties with `systemctl show example.service -p Type -p RemainAfterExit -p Result -p ActiveState -p SubState`.

## Cases to investigate

**1. A unit is enabled but inactive after boot. Does restarting explain it?** No. Check whether its target was pulled in, a condition skipped the unit, a dependency failed, or it is a completed oneshot. Journal and properties distinguish these possibilities.

**2. After adding `After=example-db.service`, the report still runs without the database being started. Why?** Ordering arranges existing jobs; it does not pull the database in. Add an appropriate activation relationship if the design requires it.

**3. The report's condition is false, but the database still starts. Is that contradictory?** Not necessarily. The condition skips the report, while its dependency may already have been pulled into the transaction as a separate job.

**4. You edit the unit, run `reload`, and the application reports loading its configuration. Has the manager applied the new `WorkingDirectory=`?** That does not establish it. Daemon-reload rereads the definition, and the process must be recreated to receive the new directory.

**5. A successful oneshot becomes `inactive (dead)`. Is this a crash?** Not necessarily. Inspect `Result` and exit status; that can be its normal lifecycle without `RemainAfterExit=yes`.

## Summary

- Confirm state, unit, and dependencies before restarting.
- Read logs for the correct time window and protect sensitive data.
- Services have different environments and permissions from shell users.
- Exit codes, timeouts, and dependency failures help identify causes.
- Change one thing at a time and keep a rollback path for critical services.

## Check your understanding

**Does a successful `systemctl restart` prove the service works correctly?** No; check health and user-facing behavior.

**If a command works in a terminal, will it necessarily work under systemd?** No; the environment and permissions may differ.

**Is increasing privileges to root a safe fix for a failed service?** No; first identify which file or resource was denied.

## Further reading

This topic connects boot and systemd units with accounts, logs, storage, and resource limits.

## Sources and limits

Brian Ward, *How Linux Works*, 3rd ed., section 6.3, pp. 139–156, introduces units, dependencies, process tracking, startup types, and socket activation. For version-specific directive behavior, see [systemd.service 262](https://www.freedesktop.org/software/systemd/man/262/systemd.service.html), [systemd.unit 262](https://www.freedesktop.org/software/systemd/man/262/systemd.unit.html), and [systemctl 262](https://www.freedesktop.org/software/systemd/man/262/systemctl.html); on another machine, compare `systemctl --version` with its matching manuals.
