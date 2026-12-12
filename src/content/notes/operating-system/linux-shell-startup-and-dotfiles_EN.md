---
title: "Designing maintainable shell startup files and dotfiles"
category: "Operating System"
tags: ["linux", "shell", "environment", "dotfiles"]
description: "Choose the right Bash or tcsh startup files, set simple defaults, and test them as a new user."
updated: 2026-10-28
translationKey: "operating-system/linux-shell-startup-and-dotfiles"
---

Shell startup files run whenever a matching shell starts. They can set `PATH`, the prompt, aliases, and `umask`, but they can also slow every terminal launch, spread a bad setting into services, or break a protocol that uses stdout. A good set of dotfiles gives users what they need while staying short, readable, and easy to repair.

## Before changing the configuration

Change a default only for a concrete reason: a prompt is hard to read, software installed in a separate path really needs to be found, or an existing file is broken. Before replacing a distribution file, check whether it loads `/etc/profile.d/`, terminal-specific configuration, or package-managed settings. A local startup file may depend on them.

Keep the number and length of startup files small. Write comments that explain why a setting exists, not just repeat the variable name. For multiple users, one clear setting is usually better than a maze of conditions for hostname, terminal type, or shell history.

## Bash: the shell mode selects the files

Login and interactive are separate properties. A shell can be both, either one, or neither. In its ordinary modes, Bash uses these paths:

| How Bash starts | User files it searches |
| --- | --- |
| Interactive login | Reads `/etc/profile`, then only the first existing, readable file among `~/.bash_profile`, `~/.bash_login`, and `~/.profile` |
| Interactive, non-login | `~/.bashrc` |
| Non-interactive, such as `bash script` | Does not read the files above; if `BASH_ENV` is set, reads the file named by that variable |

One common exception: Bash started non-interactively through certain remote-shell daemons may read `~/.bashrc`. Bash invoked as `sh`, run in POSIX mode, or started with special options follows different rules. Some distributions also add system files such as `/etc/bash.bashrc`. Treat this table as Bash's rule, then check the machine's own configuration.

A clear arrangement is to let the login profile load the environment needed for the session and then load `.bashrc` for interactive settings:

```bash
# ~/.bash_profile
[ ! -r "$HOME/.profile" ] || . "$HOME/.profile"
[ ! -r "$HOME/.bashrc" ] || . "$HOME/.bashrc"
```

Do not make the files source each other in a loop. In `.bashrc`, check that the shell is interactive before setting the prompt, aliases, or running terminal-only commands:

```bash
case $- in
    *i*) ;;
    *) return ;;
esac

PS1='\u@\h:\W\$ '
```

If you create a new `~/.bash_profile` without loading `.profile`, variables that used to come from `.profile` may disappear in a new login. Bash chooses only the first existing profile; it does not run all three in sequence.

To see which files actually ran, start a new shell through the login path you need to check: terminal, SSH, console, or script. `shopt -q login_shell` checks whether Bash is a login shell; an `i` in `$-` means it is interactive. A TTY alone does not identify the entire startup path.

## tcsh has its own syntax and files

tcsh does not read Bash syntax. At startup it looks for `~/.tcshrc`; if that file is absent, it uses `~/.cshrc`. tcsh does not split login and non-login startup using the same model as Bash. A csh/tcsh file can use `setenv` to pass a variable to child programs:

```csh
setenv PATH "$HOME/.local/bin:/usr/local/bin:/usr/bin:/bin"
setenv EDITOR vi
setenv PAGER less
umask 022
set prompt="%m:%/%% "
```

Bash commands such as `export`, `[[ ... ]]`, and `case` cannot be copied into `.cshrc`. If users need tcsh, keep its configuration short and separate. For new scripts, choose Bash or a POSIX shell with explicit scripting rules instead of using csh/tcsh for automation.

## Choose what belongs in startup files

**`PATH`.** Prefer the executable directories already configured by the distribution, commonly including `/usr/local/bin` and `/usr/bin`; their order determines which same-named command is found first. Add `~/.local/bin` or `~/bin` when the user actually installs commands there. Do not add every separate installation directory to `PATH`; use a symlink in `~/bin` or a wrapper when you need a stable command name. Do not add `.` or an empty element such as `:/usr/bin`: a command in the current directory could run in place of a trusted command. Use `./tool` explicitly when that is what you intend.

**`MANPATH`.** Usually there is no need to set it. On many systems, `man` finds manual pages through system configuration; an incomplete `MANPATH` can hide the default locations.

**Prompt.** Show only information users need, such as username, short hostname, or current directory. Bash can use `\u`, `\h`, `\W`, and `\$`; `\W` displays only the final directory component. Avoid long prompts and characters that may be interpreted as shell syntax. In particular, `>` redirects output; accidentally pasting a line that begins with it can create an empty file.

**Aliases and functions.** Aliases work for simple shortcuts but are awkward with arguments, usually are not passed to child shells, and can confuse scripts. Use a function when you need logic or parameter handling; use a separate script when behavior must work consistently outside an interactive shell. Do not silently change the behavior of standard commands, such as by adding a destructive or overwriting option.

**`umask`.** This mask removes permission bits from the mode requested when a program creates a file; it does not add or arithmetically subtract permissions and does not change existing files. Ignoring default ACLs for this example:

| Mask | File requested as `0666` | Directory requested as `0777` | Common effect |
| --- | --- | --- | --- |
| `022` | `0644` | `0755` | Others can read; useful when files are shared by default |
| `077` | `0600` | `0700` | Only the owner gets default access; more private on a multi-user machine |

A program may request a different mode or change permissions after creation; default ACLs also affect the result. Mail clients and other programs may choose their own private modes. With `077`, users may need an explicit group-sharing setup instead of widening permissions on every file.

Variables such as `EDITOR`, `VISUAL`, and `PAGER` only affect programs that read them. Choose values available on the machine and explain them when set. Do not turn startup files into a home for every application's options.

## Defaults for new users need a new-user test

On systems using `useradd`, files in `/etc/skel` are copied when a home is created with the home-creation option; account-creation tools and defaults vary by distribution. Check `useradd -D` and the distribution's documentation before changing account defaults. Do not copy an administrator's dotfiles wholesale: they may contain paths, aliases, plugins, or secrets that only make sense on that machine.

Create a test user with a clean home, write the defaults from scratch, then log in through the paths users will actually use: console, SSH, graphical terminal, and applications that need a manual page or editor. Then create a second new user and copy the startup files from the first. This second pass can reveal ownership or state assumptions left in the first home.

## What not to put in shell startup

- Do not run graphical applications from a shell startup file; not every shell belongs to a graphical session.
- Do not hard-code `DISPLAY` or `TERM`; the login manager and terminal need to provide values for the current session.
- Do not print banners or other text to stdout from files that a remote shell or automation may read. Extra output can corrupt a protocol.
- Do not set a global `LD_LIBRARY_PATH`; the wrong library can affect many programs. Use a wrapper or per-application configuration when needed.
- Do not run update checks, slow plugins, or network tasks every time a shell starts; they slow shells that do not need them.

Graphical startup files have no single rule across environments. `.xsession` and `.xinitrc` are examples, but modern display managers and desktops may use other mechanisms. Inspect the actual startup path before adding a file; a new user often needs no graphical configuration changes.

## Managing dotfiles

Version control or symlinks can synchronize configuration across machines, but a repository should not contain tokens, credentials, runtime data, or machine-specific paths without an explicit condition. Separate shared settings from per-machine settings, back up files before replacing them, and test the new configuration in a second terminal before closing the session you could use to recover.

## Check your understanding

**Does creating `~/.bash_profile` automatically run both `~/.profile` and `~/.bashrc`?** No. The new profile must explicitly source the other files if you want to keep their settings.

**Is `PATH=/usr/bin:` equivalent to `PATH=/usr/bin`?** No. An empty path element can refer to the current directory.

**Does an alias in `.bashrc` apply to `bash script`?** Not in the ordinary non-interactive mode; the script does not read `.bashrc` unless specially configured.

**Should every dotfile go into git?** Only after removing secrets, runtime data, and machine-specific configuration.

## Further reading

- [Environment, login shells, and startup files](/en/notes/operating-system/environment-login-shell-profile/): process environments and how Bash selects startup files.
- [Process environment, users, and umask](/en/notes/operating-system/linux-user-environment/): identities, service environments, and creation permissions.

## Sources

- Brian Ward, *How Linux Works*, 3rd ed., Chapter 13, pp. 335–345: design guidelines, PATH, MANPATH, prompts, aliases, umask, Bash/tcsh, new-user defaults, and startup pitfalls.
- [GNU Bash Reference Manual: Startup Files](https://www.gnu.org/software/bash/manual/html_node/Bash-Startup-Files).
- [`tcsh(1)`](https://manpages.debian.org/trixie/tcsh/tcsh.1.en.html): tcsh startup files and environment variables.
- [`useradd(8)`](https://man7.org/linux/man-pages/man8/useradd.8.html): home directories, skeleton files, and account defaults.
