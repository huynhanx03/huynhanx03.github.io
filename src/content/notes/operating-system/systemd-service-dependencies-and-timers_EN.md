---
title: "systemd services: units, dependencies, and timers"
category: "Operating System"
tags: ["linux", "systemd", "service"]
description: "Understand how service units are described, how dependencies differ from ordering, and how to inspect service state."
updated: 2026-10-29
translationKey: "operating-system/systemd-service-dependencies-and-timers"
---

systemd manages a system through named units and explicit relationships. A service is one kind of unit; a target groups units; a timer activates work at a specified time. Understanding this model helps fix the cause instead of toggling services by guesswork.

## What is in a service unit?

A unit file commonly has `[Unit]`, `[Service]`, and `[Install]` sections. `[Unit]` describes purpose, conditions, and relationships; `[Service]` specifies the command, how to track the process, and error handling; `[Install]` says which target includes the unit when it is enabled.

### Type sets the startup milestone

`Type=` tells systemd which startup milestone has been reached so the manager can continue with follow-up jobs. It is not a continuous health check. For a long-running service, keep the application in the foreground when possible so systemd can track the main process clearly. If the program forks or exposes a separate readiness signal, choose a type that matches that behavior.

| `Type=` | When does the manager consider startup complete? | How to read it and its limits |
| --- | --- | --- |
| `simple` | Immediately after creating the process, before calling `execve()` | Proceeds early; `start` can report success even if the executable is missing or the configured user is invalid. |
| `exec` | After the executable has been invoked successfully | Catches executable-invocation and process-setup failures, but does not prove the application opened its port or can accept requests. This is usually the clearer choice for a foreground service. |
| `forking` | The parent forks and exits after startup while a child continues running | For programs that detach themselves. `PIDFile=` helps systemd identify the main PID reliably; guessing can be wrong when several processes remain. Prefer foreground execution or a `READY=1` signal when the application supports it. |
| `notify` | The application sends a `READY=1` notification | The application defines its readiness milestone; it must support systemd's notification protocol. |
| `notify-reload` | Startup also waits for `READY=1`; reload waits for the reload-completion protocol | The application sends `RELOADING=1` with `MONOTONIC_USEC`, then sends `READY=1` after reloading so the manager knows when the new configuration takes effect. |
| `dbus` | The service acquires its configured `BusName=` on the system bus | Use this when the service provides a D-Bus interface; releasing the name means the service is no longer considered functional under that contract. |
| `oneshot` | The command exits | For a task that runs and finishes. Today `RemainAfterExit=no` is the default, so the unit returns to inactive; set it to `yes` to keep `active (exited)`. This differs from the book's statement on p. 148; the [oneshot state note](/en/notes/operating-system/linux-service-troubleshooting/) explains how to inspect the state. |
| `idle` | Waits until active jobs are dispatched, then runs, with a limit of about 5 seconds | Only helps keep service output from interleaving with console status messages; do not use it for ordering or readiness. |

Separate three milestones: the manager creates the process, the executable runs, and the application can actually accept a request. If a dependent needs a database that has opened its port, `Type=exec` is still insufficient; `notify` or a readiness check with bounded retries checks the right condition. See the [report/database dependency timeline](/en/notes/operating-system/linux-service-troubleshooting/).

## Dependency is not ordering

`Wants=` and `Requires=` pull in another unit with different dependency strength. `After=` and `Before=` describe start or stop order; they do not pull the other unit into the transaction. For example, a service may need `network-online.target` first, but `After=network-online.target` alone does not ensure the target starts.

`systemctl enable` creates links so a unit is pulled in at boot; `systemctl start` launches it in the current session. A unit may be enabled but failed, or active but not enabled. Check these as separate questions.

## A condition can skip a unit

`ConditionPathExists=/srv/queues/email` tells systemd to check a path just before running the unit. If the path is missing, the unit is skipped rather than moved to `failed`. This means “run this task only when the condition applies”; it does not mean “wait for a file to appear.”

If the path is on a filesystem that must be mounted, the condition does not mount it. Declare the relevant dependency, such as `RequiresMountsFor=/srv/queues`, if the service needs that filesystem. `AssertPathExists=` is similar, but a false assertion reports a job failure. When a unit does not run, distinguish a skipped condition from a failed assertion or dependency.

systemd also adds some default dependencies. A normal service is ordered after basic system initialization and stopped before shutdown; paths used by settings such as `WorkingDirectory=` or `StateDirectory=` can pull in the mounts they need. Do not copy every default dependency into every unit. Inspect the actual graph with `systemctl show` or `systemctl list-dependencies`.

## A template can create several instances

When several workers run the same program but process different queues, one `worker@.service` template can create instances such as `worker@email.service` and `worker@image.service`. In the template, `%i` is the escaped instance name and `%I` is the unescaped name. For example:

```ini
[Service]
Type=exec
ExecStart=/usr/local/bin/worker --queue %i
```

Both instances share a definition but have separate names, states, and processes. systemd places them in a slice named for the template, which helps inspect and manage the group. The instance string becomes a program argument; use controlled instance names, and do not assume systemd runs `ExecStart=` through a shell to interpret special characters.

## Environment variables and specifiers follow different rules

`EnvironmentFile=` reads variable assignments shortly before starting the command; it does not run the file as a shell script. For example:

```ini
# /etc/example/worker.env
OPTIONS=--queue image
```

```ini
[Service]
EnvironmentFile=/etc/example/worker.env
ExecStart=/usr/bin/worker $OPTIONS
ExecReload=kill -HUP $MAINPID
```

In a command line parsed by systemd, standalone `$OPTIONS` is split into multiple arguments at whitespace; `${OPTIONS}` preserves the entire value as one argument. This is systemd's substitution, not shell command substitution, globbing, or command chaining; invoke a shell explicitly if one is actually needed. An `EnvironmentFile` contains assignments, not `export` commands or shell statements. Avoid putting passwords or tokens in the environment: variables may be exposed over D-Bus and inherited by child processes; use systemd credentials for secret data.

`$MAINPID` is a special value systemd provides to commands such as `ExecReload=` when the main process is known. Sending `SIGHUP` only asks the process to begin reloading; it does not prove the new configuration has finished loading. For synchronous completion, use a command that waits or the `Type=notify-reload` protocol. By contrast, `%i`/`%I`, `%n`, and `%H` are unit **specifiers**: they come from the instance, unit name, or hostname, not from the environment. The syntax is documented in [systemd.service 262](https://www.freedesktop.org/software/systemd/man/262/systemd.service.html) and [systemd.exec 262](https://www.freedesktop.org/software/systemd/man/262/systemd.exec.html).

## Process tracking with cgroups

systemd groups a service's processes in a cgroup. A service can therefore contain a main process and child workers; the main PID alone is not the whole application. `systemctl status` helps show processes in the group, and by default systemd manages the group through the unit's lifecycle when stopping it. The same boundary is used for resource controls such as CPU or task limits.

## Restart and timers

`Restart=on-failure` can restart a process after an error, but does not replace error handling. Add a delay, limit repeated starts, and keep useful logs to avoid a restart loop hiding the cause.

A timer unit can run a service on a calendar schedule (`OnCalendar=`) or relative to boot or activity (`OnBootSec=`, `OnUnitActiveSec=`). Calendar schedules use wall-clock time; monotonic timers do not depend on the time zone. The [cron and systemd timer note](/en/notes/operating-system/linux-logs-time-jobs/) explains schedules, `Persistent=`, `AccuracySec=`, and catch-up behavior in more detail.

A timer does not create a new process for every scheduled tick. If the target service is still active, that activation does not start a second copy. When a job runs longer than its interval, the next scheduled time may have passed before the service finishes. With `OnCalendar=hourly`, suppose a backup starts at 10:00 and runs until 11:10:

| Time | What happens? |
| --- | --- |
| 10:00 | The timer starts `backup.service`. |
| 11:00 | The next hourly event arrives while the service is still running; systemd does not create another copy. |
| 11:10 | The service finishes. By default, the 11:00 event is in the past, so the timer may activate it again immediately. |
| 12:00 | With `DeferReactivation=yes`, the next run waits for the next calendar event after the service becomes inactive. |

`DeferReactivation=` applies only to timers using `OnCalendar=` and is available since systemd 257; its default is `no`. Compare runtime with the schedule and choose explicitly whether an overrun should run again immediately or wait for the next calendar tick. This setting does not turn the timer into a queue that stores every missed event. `Persistent=yes` handles a different case: if a calendar timer was inactive while the machine was powered off, it may trigger once when reactivated if a schedule was missed, rather than replaying every occurrence.

Also check the target service's state: a timer does not activate a unit that is already active. A `Type=oneshot` service with `RemainAfterExit=yes` stays active after its command exits, so a repetitive timer will usually activate it only once. For recurring runs, the unit must return to inactive between activations.

## Socket activation

Socket activation separates opening a port from running the process that serves requests. systemd holds the listening socket; when a connection arrives, it starts the service and passes the socket file descriptor to the application. Connections can wait only within the socket queue and resource limits; activation does not wait forever or guarantee that the application processed a request.

`Accept=no` is the default: systemd starts one service with the same name, such as `echo.socket` activating `echo.service`, and passes it the listening socket. The application accepts multiple connections and this often suits a daemon serving sustained traffic. `Accept=yes` creates an instance from a template such as `echo@.service` for each connection; each process receives an already accepted socket. This can simplify a single-connection handler and isolate instances, but each connection creates another unit and process. Set a limit such as `MaxConnections=` for this model; new connections may be refused after the limit is reached. The application must support systemd's socket-passing interface or a suitable `StandardInput=socket` setup.

A socket unit alone does not mean the service can only run through that socket: the service can still be started independently, in which case it must open its own socket. Add an explicit dependency if the service must be tied to the socket unit. `systemctl status` shows unit state and processes in its cgroup; `systemctl list-jobs` helps identify waiting jobs. After editing a unit file, `daemon-reload` rereads its definition; this differs from reloading configuration inside a running service.

### Trace a socket from connection to stdin and stdout

The book uses a tiny program to make `Accept=yes` concrete:

```ini
# echo.socket
[Socket]
ListenStream=22222
Accept=yes

# echo@.service
[Service]
ExecStart=/bin/cat
StandardInput=socket
StandardOutput=inherit
```

When a client connects to port 22222, systemd accepts the connection and starts an instance from `echo@.service`. `StandardInput=socket` connects the accepted socket to `/bin/cat`'s standard input; `StandardOutput=inherit` sends standard output to the same connection. `cat` only has to copy the bytes it reads to its output, so the client receives what it sent. The example application does not bind a port or call `accept()` itself, but it still has to read and handle the byte stream according to its protocol.

This is an inetd-style arrangement for a simple handler, not a complete setup for every server. If you change it to `Accept=no`, the default service name is `echo.service`, not the `echo@.service` template; systemd passes the listening socket to that single service. The service must handle multiple clients through the corresponding socket-activation interface. This model does not put each accepted connection on standard input.

## Find unit files and understand override precedence

systemd searches several directories for units; package files and administrator configuration have different locations. On many current distributions, `/usr/lib/systemd/system/` contains package-installed units, `/etc/systemd/system/` contains administrator configuration, and `/run/systemd/system/` holds temporary changes for the current boot. Some older systems use `/lib/systemd/system/`; exact paths and precedence depend on the distribution, systemd version, and running manager.

```sh
systemctl show -p UnitPath --value  # paths used by the running manager
systemd-analyze unit-paths          # paths compiled into this tool
systemctl cat name.service           # selected unit and its drop-ins
```

The path commands answer slightly different questions: `systemctl show` asks the current manager; `systemd-analyze unit-paths` lists paths known to that binary and may not reflect another manager or its runtime configuration. `systemctl cat` helps reveal the main fragment and the drop-ins actually applied.

Do not edit a package-installed unit directly because a package upgrade may replace it. Put local changes in a separate file, such as `/etc/systemd/system/name.service.d/20-local.conf`. Drop-ins are merged with the original unit. When directories contain drop-ins with the same name, the higher-priority directory wins; differently named drop-ins are applied in filename order. This preserves new package configuration while changing only the settings you need.

For list-valued directives such as `ExecStart=`, clear the inherited list before defining a replacement command:

```ini
[Service]
ExecStart=
ExecStart=/usr/local/bin/example --safe
```

The empty `ExecStart=` resets the inherited list; the following line becomes the command. Not every directive can be reset this way: dependencies such as `After=` can be added by a drop-in but cannot be removed by assigning an empty value. To remove a dependency from the original unit, you must replace the whole unit; the tradeoff is that your copy will not automatically receive future vendor unit changes. See [systemd's unit and drop-in rules](https://www.freedesktop.org/software/systemd/man/262/systemd.unit.html).

## How to investigate

- `systemctl list-units --type=service`: services the manager currently keeps in memory; by default it mainly shows active units, units with pending jobs, or failed units.
- `systemctl list-units --all --full --type=service`: also includes loaded but inactive units and does not shorten long names.
- `systemctl list-unit-files --type=service`: service unit files installed on disk and their enablement state; use it to find templates or files that are not loaded.
- `systemctl status name.service`: recent state and a few log lines.
- `systemctl show name.service -p ActiveState -p SubState -p MainPID`: machine-readable properties for scripts or other commands.
- `systemctl cat name.service`: original configuration and overrides.
- `systemctl list-dependencies name.target`: dependency tree.
- `systemctl list-jobs`: state-change operations that are running or waiting.
- `systemd-cgls --unit name.service`: process tree in the service's cgroup.
- `journalctl -u name.service -b`: unit logs from the current boot.
- `systemctl daemon-reload`: reread edited unit files.

`list-units` and `list-unit-files` answer different questions: which units the manager is tracking and which unit files exist on disk. In the `list-units` table, `LOAD` says whether the definition could be loaded, `ACTIVE` is the high-level state, and `SUB` is a more detailed state that depends on the unit type. `status` is human-readable and includes cgroup processes plus a few recent log lines; use `journalctl` for a longer history or an earlier boot.

A job is a request such as start, stop, or reload that the manager is processing; it is not shell job control. When a job starts slowly, other jobs may wait for its dependency; use `list-jobs` to see the wait and compare it with the journal for the unit holding things up. After editing, check for configuration errors before restarting. Use an override under `/etc/systemd/system/...d/` when changing a package-provided unit so package updates do not erase the change.

## Check your understanding

**Does `After=` automatically start the referenced unit?** No. It sets order only if both units enter the transaction.

**Does `enabled` mean that a service is currently running?** No.

**Will `worker@.service` appear in `systemctl list-units`?** Usually not: it is a template that has not been instantiated. Use `systemctl list-unit-files` to find the template file; after an instance such as `worker@image.service` exists, that instance can appear in the loaded-unit list.

**Is `list-jobs` a list of background shell commands?** No. It lists unit state-change requests that the systemd manager is processing or waiting to process.

**Does `Type=exec` guarantee that the application is ready to accept requests?** No. It only confirms that the executable was invoked; application readiness needs a different signal.

**Why does a drop-in need an empty `ExecStart=` before a new command, but cannot use an empty `After=` to remove a dependency?** `ExecStart=` is a list directive with reset semantics; dependencies are accumulated and do not support that kind of removal in a drop-in.

**Does `EnvironmentFile=` run `export OPTIONS=...` as a shell would when sourcing a file?** No. It reads assignments using systemd's syntax; that syntax is not a shell.

**Which service does a timer invoke?** Usually one with the same name, unless `Unit=` specifies another.

**What if the service is still running when the next `OnCalendar=` event arrives?** systemd does not run a parallel copy; it leaves the current service running. By default, it may activate again as soon as that service finishes if the next event is already in the past. `DeferReactivation=yes` waits for the next calendar tick after the service becomes inactive.

**Does `Persistent=yes` replay every calendar event missed while the machine was off?** No. For a calendar timer, if at least one event was missed, it may activate the service once when the timer becomes active again.

**Why will a repetitive timer not start a oneshot service again when `RemainAfterExit=yes`?** The command has exited, but the unit remains active; timers do not reactivate an already-active unit.

**Does `ConditionPathExists=` wait for a filesystem mount or file creation?** No. It checks when the unit is about to run; add a mount dependency if the service needs that filesystem.

**When should you choose `Accept=yes`?** When each connection can use its own instance and the process cost is acceptable. For a high-load daemon, one service receiving the listening socket (`Accept=no`) usually avoids activation cost per connection.

**If you change `Accept=yes` to `no` in the echo example but keep `echo@.service`, will systemd still create one echo handler per client?** No. With the default naming, systemd looks for `echo.service` and passes that one service the listening socket. It does not create an `echo@...` instance per client or connect each accepted socket to `stdin`; the service must accept multiple connections from the listening socket.

## Read next

When a service runs but still fails, the journal and system logs provide timestamps and original messages.

## Sources and scope

Brian Ward, *How Linux Works*, 3rd ed., section 6.3, pp. 139–156, provides the basis for units, process tracking, dependencies, and socket activation. Version-dependent details were checked against [systemd.service 262](https://www.freedesktop.org/software/systemd/man/262/systemd.service.html), [systemd.socket 262](https://www.freedesktop.org/software/systemd/man/262/systemd.socket.html), [systemd.timer 262](https://www.freedesktop.org/software/systemd/man/262/systemd.timer.html), [systemd.unit 262](https://www.freedesktop.org/software/systemd/man/262/systemd.unit.html), [systemd-analyze 262](https://www.freedesktop.org/software/systemd/man/262/systemd-analyze.html), [systemctl 262](https://www.freedesktop.org/software/systemd/man/262/systemctl.html), [systemd-cgls 262](https://www.freedesktop.org/software/systemd/man/262/systemd-cgls.html), [systemd.exec 262](https://www.freedesktop.org/software/systemd/man/262/systemd.exec.html), [systemd.kill 262](https://www.freedesktop.org/software/systemd/man/262/systemd.kill.html), and [systemd.resource-control 262](https://www.freedesktop.org/software/systemd/man/262/systemd.resource-control.html). On another machine, use manuals matching the version reported by `systemctl --version`.
