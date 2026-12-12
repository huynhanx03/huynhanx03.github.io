---
title: "Environment Variables, Login Shells, and Startup Files"
category: "Operating System"
tags: ["linux", "shell", "environment"]
description: "Understand where processes get their environment, how PATH works, and why an interactive terminal differs from a service."
updated: 2026-10-28
translationKey: "operating-system/environment-login-shell-profile"
---

An environment is a set of name/value pairs inherited when a process creates a child. It passes configuration such as `PATH`, `HOME`, locale, and proxy settings, but each process has its own environment; changing the current shell does not modify the environment of processes that are already running.

## `PATH` and locating programs

When a command has no `/`, the shell searches executable directories in `PATH` order. `command -v tool` shows what the shell will select; `which` may be a separate program and does not always reflect aliases or functions. Putting an untrusted directory at the start of `PATH` may cause a fake binary to run first.

`export NAME=value` puts a variable in the environment of child commands. `NAME=value command` applies only to that process. `env` inspects or constructs an environment; `env -i` starts with a clean environment to reproduce hidden-variable dependencies.

## Login, interactive, and non-interactive shells

A login shell may read a profile file; an interactive shell reads an interactive configuration file. Names and order depend on the shell. Bash commonly distinguishes `.bash_profile` or `.profile` from `.bashrc`. A terminal emulator, SSH login, cron job, and systemd service may start a shell differently.

Thus, a command that works in a terminal but fails as a service commonly has issues with `PATH`, `HOME`, permissions, working directory, locale, or a missing TTY. A unit should explicitly define `Environment=`, `EnvironmentFile=`, `WorkingDirectory=`, and an executable path when needed.

## Follow one variable through parent, child, and the next invocation

Assume an ordinary Bash session with no startup hook changing `APP_MODE`. The example uses an illustrative variable rather than changing machine configuration:

```bash
unset APP_MODE
APP_MODE=dev
sh -c 'printf "<%s>\n" "${APP_MODE-unset}"'  # <unset>
export APP_MODE
sh -c 'APP_MODE=child; printf "<%s>\n" "$APP_MODE"'  # <child>
printf '<%s>\n' "$APP_MODE"  # <dev>
APP_MODE=once sh -c 'printf "<%s>\n" "$APP_MODE"'  # <once>
printf '<%s>\n' "$APP_MODE"  # <dev>
```

Initially `APP_MODE` is only a shell variable, so it is absent from the environment supplied to `sh`. `export` marks it for inclusion in subsequently executed commands with its current value. The child changes its copy to `child`; the parent keeps `dev`. An assignment before the external command `sh` supplies `once` for that invocation; the parent then continues with `dev`. These are predicted results from shell rules, not an executed transcript.

`export` neither updates existing processes nor creates a return channel. For a child to affect its parent's configuration, an explicit protocol or code sourced by the parent is needed. `. ./settings.sh` executes the file in the current shell and can change variables and directory; it executes code rather than merely loading safe data. Functions and aliases also belong to shell state; do not assume all child commands receive them.

## Which startup file does Bash choose?

Login and interactive are separate properties: a shell can have both, either, or neither. This table describes Bash invoked as `bash` in its ordinary mode, without options disabling startup or special privilege cases:

| Invocation | Files read |
| --- | --- |
| Interactive login, or noninteractive with `--login` | `/etc/profile`, then the first existing readable file among `~/.bash_profile`, `~/.bash_login`, `~/.profile` |
| Interactive, not login | `~/.bashrc` |
| Ordinary noninteractive invocation, such as `bash script` | The file named by `BASH_ENV`, when set |

Bash does not automatically read all three user profiles. Creating `.bash_profile` when only `.profile` existed may hide earlier settings at the next login because the new file wins. A login shell reads `.bashrc` when its profile explicitly sources it, not because every login shell automatically reads `.bashrc`. Distributions may add `/etc/bash.bashrc` or source `/etc/profile.d/`; inspect the machine's files rather than treating that as a universal Bash rule.

Debugging exceptions matter: noninteractive Bash invoked by a remote shell daemon may read `.bashrc`, and Bash invoked as `sh` follows different rules. Thus “noninteractive shells never read rc files” is also too strong. [GNU Bash startup files](https://www.gnu.org/software/bash/manual/html_node/Bash-Startup-Files) defines these branches; the manual was checked on 2026-10-27.

In Bash, `case $- in *i*) ... ;; esac` detects interactivity; `shopt -q login_shell` checks login status. A leading `-` in `$0` indicates a traditional login invocation, but `bash --login` does not require that prefix. Having a TTY alone does not determine shell classification or every startup file.

## How a profile change hides a command

Suppose `.profile` currently contains `export PATH="$HOME/.local/bin:$PATH"`, and that directory contains `report-tool`. You then create `.bash_profile` containing only a greeting. Login Bash selects the new file, so `.local/bin` is not added. An existing terminal still finds the tool using its old environment, while a new login cannot. These invocations started from different states.

One deliberate arrangement is for `.bash_profile` to source `.profile` and then `.bashrc`, provided `.profile` contains compatible code and does not source back to create a loop:

```bash
# ~/.bash_profile
[ ! -r "$HOME/.profile" ] || . "$HOME/.profile"
[ ! -r "$HOME/.bashrc" ] || . "$HOME/.bashrc"
```

Place a guard before interactive-only material in `.bashrc`:

```bash
case $- in
    *i*) ;;
    *) return ;;
esac
PS1='\u@\h:\w\$ '
```

The guard prevents prompts, aliases, or output-producing commands from running in certain noninteractive sessions that read rc files. Settings a script actually requires should not be hidden behind this guard with an expectation that scripts find them automatically. Avoid greetings on stdout in startup files that remote commands may read: that output can corrupt a stream parsed by the caller. Terminal and graphical sessions supply `TERM` and `DISPLAY`; hardcoding them in startup files often breaks other sessions. Editing startup files does not change existing shells; sourcing them again also repeats every side effect.

## PATH and file creation permissions configure different behavior

With `PATH=/opt/team/bin:/usr/bin`, an external `report-tool` prefers the executable under `/opt/team/bin` if an alias, function, or builtin does not resolve first. `type -a report-tool` shows multiple candidates. `./report-tool` contains `/`, so it bypasses that PATH search. Bash caches commands; `hash -r` can help when installing or removing executables makes an old result confusing.

The current directory is represented by more than `.`: empty PATH components such as `/usr/bin:` or `:/usr/bin` mean it too. Including the working directory in command search lets the same command name execute different code after a directory change; use an explicit `./tool` when that is intended. [Bash: PATH](https://www.gnu.org/s/bash/manual/html_node/Bourne-Shell-Variables.html) specifies empty-component behavior.

`umask` removes permission bits during file creation; it does not control command search. Ignoring default ACLs for this calculation, a program requesting `0666` with mask `0022` gets `0644`; a directory requesting `0777` gets `0755`. With mask `0077`, those become `0600` and `0700`. As [umask(2)](https://man7.org/linux/man-pages/man2/umask.2.html) specifies, the operation is `requested & ~mask`, not general arithmetic subtraction; regular files do not automatically acquire execute permission. Existing permissions are unchanged, and an application may change mode after creation. A daemon running as another user may be unable to read a new file created with `0077`; choose a sharing arrangement deliberately instead of opening all permissions.

`EDITOR`, `VISUAL`, `PAGER`, locale variables, and pager options affect programs that actually use them. Wider configuration affects more programs: a global `LD_LIBRARY_PATH` can make unrelated applications load unintended libraries. Prefer a dedicated wrapper when one application needs an altered environment.

## Secrets and troubleshooting

Environment variables are convenient for configuration but are not a perfect secret store: they may appear in dumps, logs, or process inspection depending on the system. Do not print the entire environment when sharing logs. Use an appropriate secret mechanism and restrict access for sensitive values.

To compare environments, use `env | sort` carefully, `printf '%s\n' "$PATH"`, `pwd`, and `id`, and check how the process was started. Do not add a global `export` to every profile just to fix one service.

## Reason about a new environment

**1. You add a tool to `.bashrc`, but a systemd service still cannot find it. Should it be added to every profile?** No. First identify the executable, user, and whether the service invokes a shell. Define its required environment/path at the service's launch point; interactive rc files are not its contract.

**2. A child script executes `export APP_MODE=prod` and exits. What does its parent terminal print?** Its previous value. Export affects commands subsequently executed by the child, not its ancestor's environment.

**3. `.profile` has the required PATH but a new `.bash_profile` does not source it. Why do only new logins fail?** Bash selects the first readable profile; older shells retain state acquired before the change. Repair the sourcing relationship and check a fresh session.

**4. With requested mode `0600` and umask `0022`, does a file become `0644`?** No. A mask removes bits; it cannot add group/other read access. The result remains `0600`, assuming no default ACL.

## Check your understanding

**If a child process changes `PATH`, does it change the parent's `PATH`?** No.

**Does cron certainly read `.bashrc`?** No.

**Does `PATH` only affect the shell?** It is usually passed to child programs and can be used by libraries to locate executables.

## Further reading

When building software, the environment, compiler, linker, and library paths all affect which program is created and run.

## Sources

Brian Ward, *How Linux Works*, 3rd ed., Chapter 13, pp. 335–345: process environments, PATH, and how Bash selects profiles by shell mode. See [shell startup and dotfiles](/en/notes/operating-system/linux-shell-startup-and-dotfiles/) for Bash/tcsh defaults and new-user setup. Examples were not executed during this editorial pass.
