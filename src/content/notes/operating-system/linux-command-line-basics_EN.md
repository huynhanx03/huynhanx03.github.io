---
title: "Linux command line: paths, files, and basic tools"
category: "Operating System"
tags: ["linux", "command line", "filesystem"]
description: "Use absolute and relative paths, navigate files, and understand what common commands do."
updated: 2026-10-28
translationKey: "operating-system/linux-command-line-basics"
---

A terminal provides input and output; a shell reads commands and decides how to run them. A command usually has a program name, arguments, and options, but some names are shell built-ins or functions. For example, `cd` must change the current shell's working directory, so it cannot run only in a separate child process.

## Absolute and relative paths

An absolute path starts at `/`; a relative path is interpreted from the process's working directory. `.` means the current directory, `..` its parent, and `~` is commonly expanded by the shell to the home directory. Use `pwd` to see where the shell is. `pwd -P` reports the physical path after following symlinks; ordinary `pwd` may preserve the logical path.

```sh
pwd
cd /var/log       # absolute path
cd ../lib         # relative path from /var/log
cd                # return to the shell's home directory
```

Names beginning with a dot are still ordinary file names; `ls` and globs do not show or match them by default. `ls -la` includes these names and displays metadata. Some Bash options change glob behavior, so a script should know which shell and options it uses.

## Create, copy, rename, and remove

`cat file` reads contents; `touch file` creates an empty file if it does not exist or updates its timestamp if it does. `cp` copies; `mv` usually only renames a directory entry within one filesystem, while moving across filesystems may require copying data and then removing the old name. `rm` removes a name from a directory and does not normally send it to a trash folder. A process holding a file descriptor may continue to use an unlinked inode until it closes that descriptor.

`mkdir -p` creates missing directory levels; `rmdir` removes only empty directories; `rm -r` traverses an entire tree. Before a recursive or force operation, print and verify the expanded path. If a name begins with `-`, place `--` before it when supported, for example `rm -- -notes`. `--` ends option parsing; it does not make an incorrect path safe.

## Globs and searching

The shell expands `*.log` into matching names before it starts the program; `grep` usually receives those names rather than expanding the asterisk itself. `*` matches zero or more characters, while `?` matches exactly one. In Bash, an unmatched glob is usually kept literally by default; shell options can change this. Quote a pattern when you want to pass it unchanged to `find` or `grep`.

`find /path -name '*.log'` walks the actual tree and can filter by metadata; quotes prevent the shell from expanding the pattern before `find` sees it. `locate` usually searches an index updated periodically, so a new file may not appear. `grep` searches contents; `file` guesses a format from bytes and metadata; `stat` reports metadata; a file extension is only a naming convention.

Tools such as `head`, `tail`, `sort`, `uniq`, `diff`, and `less` are often combined in pipelines to narrow output. `ls -l` shows selected metadata and permissions; `ls -a` includes dotfiles. When the syntax is unclear, use `--help`, `info`, or the manual instead of guessing from a command's name.

## Find the right manual page

A title can refer to a command, a system call, or a configuration-file format. `man open` usually displays the first matching page; include a section to choose the right layer: `man 1 printf` documents a command, `man 2 open` a system call, `man 3 printf` a library function, and `man 5 passwd` a file format. Common sections are 1 commands, 2 system calls, 3 libraries, 4 special files, 5 formats/conventions, 6 games, 7 overviews/conventions, and 8 administration commands. The installed page's title and section are the final guide because page sets and lookup order vary between systems.

`man -k keyword` (often equivalent to `apropos keyword`) searches the names and short descriptions of indexed pages. A manual is mainly a reference: use `SYNOPSIS` for call forms, `OPTIONS` for flags, `DESCRIPTION` for behavior, and `ERRORS`/`RETURN VALUE` for diagnosis. `--help` is often quicker for a command; `info` may provide a longer guide for GNU tools.

## Basic permissions

`ls -l` displays file type, owner, group, and permissions for owner/group/others. On a regular file, `r` allows reading bytes, `w` allows changing contents, and `x` allows executing it as a program. On a directory, `x` means traversal: without it, a path cannot reach child names; `r` permits listing names but does not itself grant traversal. Opening a file by path also checks permissions on each parent directory.

The permission string has one object-type character followed by three permission groups for owner, group, and others. For example, `-rwxr-xr--` begins with `-` for a regular file, then `rwx` for the owner, `r-x` for the group, and `r--` for others. The numeric form adds the bits `r=4`, `w=2`, and `x=1` within each group: owner `4+2+1=7`, group `4+0+1=5`, and others `4+0+0=4`. The same permissions are therefore written as `754`. This number encodes only the nine permission bits; ACLs, process identity, mount options, and other security policies may still affect access.

A numeric mode can add a leading digit for special bits: set-user-ID `4`, set-group-ID `2`, and sticky `1`. Thus `4755` combines set-user-ID with permissions `755`. In `ls -l`, `s` in the owner's execute position marks set-user-ID; when the executable runs, the kernel may set its effective UID to the file's owner. Conditions such as a `nosuid` mount, `no_new_privs`, or tracing can suppress that change; the process still runs in user mode. `s` in the group position relates to set-group-ID, while `t` on a directory such as `/tmp` restricts who may remove names there. Do not add these bits merely to “fix permissions”; they change identity or deletion behavior at execution time.

`chmod` changes a mode; `chown` changes owner/group and usually requires suitable privilege. An octal mode such as `644` sets all three permission sets at once; a symbolic mode such as `g+r` adds one permission. `umask` filters permissions requested when a program creates a file, so the resulting mode also depends on the program and any default ACL.

A symlink stores a path to a target; the target may not exist or may itself be another symlink. `ln -s target link` creates a symlink, while `ln target link` creates a hard link if the filesystem allows it. Reversing the arguments or omitting `-s` can create a different object than intended. Access through a symlink is usually checked against the target; deleting the link name does not mean deleting the target.

## Read an error before trying a fix

An error message is a clue about the failed operation, not a full diagnosis. A program commonly turns a system-call or library error code into a line of text; check the command, path, identity, and filesystem state before changing permissions or adding `sudo`.

| Common message | What to check first |
| --- | --- |
| `No such file or directory` | A component of the path may be missing; check each component and the working directory, not only the final name. |
| `Not a directory` | A component in the middle of the path is a file or another object that cannot serve as a directory. |
| `Permission denied` | Check the UID/GID, permissions on the file, and traversal permission on every parent directory; then consider ACLs or security policy. |
| `No space left on device` | Check block and inode capacity on the target filesystem; if the system uses quotas, inspect the quota separately. |

For example, if `mkdir work/logs` reports `Not a directory`, inspect `work`: it may be a file rather than a directory. If `cat /a/b/report` says the path does not exist, check `/a`, `/a/b`, and then `report`; the message does not always identify which component is missing.

## Environment variables and command lookup

A shell variable belongs to the current shell unless it is exported; an environment variable is passed to child processes. `PATH` is a colon-separated list of directories Bash searches for an executable when a command name contains no `/`. Bash checks functions and built-ins before executables in `PATH`; within `PATH`, it searches earlier directories first. Putting `.` at the front can cause an untrusted file to run instead of the intended command.

```sh
PATH="$HOME/bin:$PATH"
export PATH
command -v ls
```

`command -v` shows how the shell resolves a name. When starting a program from a script, choose its path and environment deliberately; do not assume a terminal, service, and cron job have the same `PATH`.

## Edit a command line before running it

In interactive Bash, Readline lets you edit the line you are typing before the shell executes it. With the default Emacs-style keymap, `Ctrl+A` moves to the start of the line, `Ctrl+E` to its end, `Ctrl+U` removes text from the cursor back to the start, `Ctrl+K` removes text from the cursor to the end, and `Ctrl+R` searches backward through command history. Pressing Enter submits the line to the shell; editing a command that has not run does not change a file or undo the effects of a command that already ran.

The keymap is configurable, and Bash also offers a vi-style editing mode. This still edits the text waiting to run. To change a file, open a text editor such as `vi`, `nano`, or Emacs if one is installed; changes reach the file when they are saved in the editor.

## Summary

- The working directory determines how a relative path is interpreted.
- The shell expands globs before a command receives its arguments.
- A move across filesystems may require copying data.
- `rm` removes names directly; verify targets before recursive or force operations.
- Permissions, ownership, groups, and symbolic links all affect actual access.

## Check your understanding

**Will `find` certainly receive the pattern in `find . -name *.log`?** No. The shell may expand `*.log` first; write `find . -name '*.log'` so `find` receives the pattern.

**Does a shell variable automatically appear in every child program?** No. Export it to include it in the environment.

**Can a file removed with `rm` normally be restored from a trash folder?** No; `rm` usually removes the name directly.

**Is `chmod 644 directory` enough to reach a file inside by path?** No. A directory usually needs traversal permission (`x`) to reach child entries.

**Which numeric mode matches `-rw-r-----`?** `640`: the owner has `rw-` (`4+2`), the group has `r--` (`4`), and others have no permission (`0`).

**Does `Ctrl+R` immediately run an old command?** No. It searches history; inspect the recalled line, edit it if needed, and press Enter to run it.

**To read the system-call contract for `open`, should you run `man open` or `man 2 open`?** `man 2 open`; section 2 covers system calls. Section 1 may contain a command with the same name.

**`mkdir work/logs` reports `Not a directory`; should you retry with `sudo`?** Not yet. First inspect `work`; this error usually says that one path component is not a directory, which higher privileges cannot fix.

## Read next

Connect commands through streams and pipelines in [Shell streams and pipelines](/en/notes/operating-system/shell-streams-and-pipelines/); also see the [Linux filesystem hierarchy](../linux-filesystem-hierarchy/) and [UIDs, groups, and sudo](../linux-user-groups-sudo-authentication/).

## Sources

- Brian Ward, *How Linux Works*, 3rd ed., Chapter 2, pp. 11–24 and 29–40: the shell, paths, globs, variables, `PATH`, permissions, common errors, manual sections, and symlinks.
- [Bash: shell expansions](https://www.gnu.org/software/bash/manual/html_node/Shell-Expansions.html), [command search and execution](https://www.gnu.org/software/bash/manual/html_node/Command-Search-and-Execution.html), and [command-line editing with Readline](https://www.gnu.org/software/bash/manual/html_node/Command-Line-Editing.html); [GNU Coreutils manual](https://www.gnu.org/software/coreutils/manual/coreutils.html).
- Linux man-pages [`man(1)`](https://man7.org/linux/man-pages/man1/man.1.html), [`man-pages(7)`](https://man7.org/linux/man-pages/man7/man-pages.7.html), and [`errno(3)`](https://man7.org/linux/man-pages/man3/errno.3.html): manual sections, section-specific lookup, and error codes.
- GNU Coreutils [`chmod(1)`](https://man7.org/linux/man-pages/man1/chmod.1.html) and Linux [`execve(2)`](https://man7.org/linux/man-pages/man2/execve.2.html): special mode bits and conditions for set-user-ID when executing a program.
