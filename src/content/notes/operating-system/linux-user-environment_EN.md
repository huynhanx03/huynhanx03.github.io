---
title: "Process environments, user identity, and umask"
category: "Operating System"
tags: ["linux", "environment", "process", "permissions"]
description: "Separate process variables, identity, and file permissions to explain why a program behaves differently in a terminal and a service."
updated: 2026-10-28
translationKey: "operating-system/linux-user-environment"
---

When a program works in a terminal but fails as a service, it may have received a **different environment**, run as a **different identity**, or have **different permissions**. These three things affect the same program, but they need to be checked separately.

## The environment passes from a parent process to a child

An environment is a set of name/value pairs that a process receives when it is created. A shell can keep a local variable that has not been exported; when it starts a child program, only variables placed in the environment are passed on. The child receives its own set of values. If it changes `PATH`, that change does not travel back to the parent shell or alter processes that are already running.

```sh
APP_MODE=dev
sh -c 'printf "%s\n" "${APP_MODE-unset}"'   # unset
export APP_MODE
sh -c 'printf "%s\n" "$APP_MODE"'          # dev
```

Some common variables:

| Variable | Common role |
| --- | --- |
| `PATH` | Directories programs search for an executable by name |
| `HOME` | Home directory that programs may use for user configuration and data |
| `LANG`, `LC_*` | Locale: language, number/date formats, and character rules |
| `TMPDIR` | Temporary directory some programs choose for scratch files |
| `EDITOR`, `VISUAL`, `PAGER` | Program choices used by tools that consult these variables |

Not every program reads every variable. An environment is an intentional configuration interface, not an automatic way to apply every system setting.

## Identity controls what a process may do

Each process has a UID, a GID, and may have supplementary groups. The kernel uses these IDs when checking file permissions and some system operations. Account names are easier to read; permission checks mostly use numeric IDs and ACLs.

```sh
id
getent passwd "$USER"
```

`id` shows the user and groups of the current command; `getent` looks up account information through the sources configured on the system. Adding a user to a group does not change credentials in an already-open shell or its processes. Start a new session or a process under an environment where the updated group membership is present.

Two programs using the same username can still differ because they started from different sessions, groups, environments, working directories, or namespaces. To understand a permission failure, follow the process's actual identity and inspect permissions on every directory in the path, ACLs, mounts, and service policy.

## A service does not automatically read a terminal profile

A systemd service does not normally start as a user's login shell. `ExecStart=` usually runs the specified executable; a shell profile runs only if the service explicitly invokes a shell. Do not rely on `.bashrc` to supply a service's `PATH` or application variables.

Declare what the service needs in its unit or drop-in: `User=`, `Group=`, `WorkingDirectory=`, `Environment=`, or `EnvironmentFile=`. Use an explicit executable path and add only variables the service needs. A system service and a user service also have different environments.

```sh
systemctl cat example.service
systemctl show example.service --property=User,Group,WorkingDirectory,Environment
systemctl status example.service
```

`Environment=` values may contain sensitive information; do not paste the output into a public ticket or chat. Inspect the effective unit and service logs, not only the terminal environment used to type commands.

## `umask` limits permissions on newly created files

`umask` removes permission bits from the mode a program requests when creating a file or directory. It is not the resulting mode, does not grant extra access, and does not modify existing files. Ignoring default ACLs:

| Requested mode | `umask 022` | `umask 077` |
| --- | --- | --- |
| File `0666` | `0644` | `0600` |
| Directory `0777` | `0755` | `0700` |

The bitwise rule is `final mode = requested mode & ~umask`. A program can request a stricter mode or call `chmod` after creation. A directory's default ACL can also make the result differ from this simple calculation. A daemon running as another user may not read files created with `umask 077`; design an explicit group or ACL-sharing policy instead of opening permissions for everyone.

## The environment is not a secret vault

Environment variables are convenient for passing configuration to child processes, but should not be treated as a secret store. Depending on the system and who can inspect it, values may appear in logs, crash dumps, or process-inspection tools. Avoid dumping the entire environment while diagnosing an issue that may include tokens or passwords; print only the variable you need. For production secrets, use a platform-appropriate secret mechanism and restrict which users or processes can read them.

## A workflow for environment differences

When a command works in a terminal but fails as a service, check in this order:

1. Identify the actual executable and arguments the service starts; do not assume it uses an alias or function.
2. Check `User=`, `Group=`, supplementary groups, and permissions on files and directories.
3. Compare `PATH`, `HOME`, locale, `WorkingDirectory=`, and required application variables.
4. Confirm that the data directory, mount, ACLs, and `umask` suit the service identity.
5. Read the service log and effective environment; do not use an interactive profile as the fix.

`pwd`, `id`, `printf '%s\n' "$PATH"`, `command -v executable`, and `systemctl show` help inspect each part. `command -v` describes how the current shell resolves a command; for a service, inspect the executable in the unit because the service may not invoke a shell.

## Check your understanding

**A child exports a new variable and exits. Does the parent shell see it?** No. The environment passes to the child when it is created; it has no automatic channel back to the parent.

**If a service uses the same username as a terminal, does it surely have the same permissions?** No. Groups, environment, working directory, and launch configuration can still differ.

**Does `umask 077` create files with mode `077`?** No. It removes bits from the mode requested by the program.

**If a terminal has `PATH`, does the service have it too?** Not necessarily. The service needs the value in its own environment.

## Further reading

- [Environment, login shells, and startup files](/en/notes/operating-system/environment-login-shell-profile/): Bash startup and how the environment passes between processes.
- [Designing shell startup files and dotfiles](/en/notes/operating-system/linux-shell-startup-and-dotfiles/): PATH, prompts, umask, and defaults for new users.

## Sources

- Brian Ward, *How Linux Works*, 3rd ed., Chapter 13, pp. 335–345: user environments, `PATH`, `umask`, and per-user configuration scope.
- [`environ(7)`](https://man7.org/linux/man-pages/man7/environ.7.html), [`execve(2)`](https://man7.org/linux/man-pages/man2/execve.2.html), [`umask(2)`](https://man7.org/linux/man-pages/man2/umask.2.html).
- [systemd `systemd.exec`](https://www.freedesktop.org/software/systemd/man/latest/systemd.exec.html): execution environments and working directories for unit processes.
