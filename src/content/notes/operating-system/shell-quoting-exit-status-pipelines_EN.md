---
title: "Shell Quoting, Exit Status, and Safe Pipelines"
category: "Operating System"
tags: ["linux", "shell", "bash"]
description: "Follow how a shell turns a command line into arguments and streams, then preserve failures when programs are connected."
updated: 2026-10-28
translationKey: "operating-system/shell-quoting-exit-status-pipelines"
---

A shell does not simply pass a line of text unchanged to a program. It reads syntax, recognizes operators such as `|` and `>`, expands variables and commands, and may split values into words and expand wildcards before invoking a program. Many quoting bugs happen because we think “this is one filename,” while the shell has already turned it into several arguments.

The examples here use Bash. `sh`, Bash, Zsh, and PowerShell do not share the same syntax or rules in every case; choose an interpreter explicitly in a script's shebang and do not casually mix syntax from different shells.

## How does the shell create arguments?

Suppose we want to search `/etc/passwd` for the text `r.*t`:

```sh
grep r.*t /etc/passwd
```

The shell handles the `*` wildcard before `grep` runs. If the current directory contains names that begin with `r` and end with `t`, the shell may replace `r.*t` with those filenames. `grep` then receives a different command from the one we intended. Quote the pattern so the shell passes it unchanged:

```sh
grep -- 'r.*t' /etc/passwd
```

A useful simplified model is: the shell parses syntax; expands variables, command substitutions, and arithmetic; may perform word splitting and then globbing on unquoted words; and finally removes the quotes used to control the shell. Quotes do not reach the program as literal characters. The shell also processes redirections to connect stdin/stdout/stderr before the command runs.

`*`, `?`, and `[abc]` are shell filename patterns; they are not regular expressions. A pattern passed to `grep` is a regular expression and normally needs quoting. Choose where expansion should occur: leave a desired shell wildcard outside quotes; quote a regular expression or data that the program should receive unchanged.

## Single quotes, double quotes, and backslashes

| Form | What the shell does | When to use it |
| --- | --- | --- |
| `'literal * $name'` | Preserves the characters inside; does not expand variables or wildcards. | Literal data such as a regex, pattern, or text. |
| `"$name/*.log"` | Expands `$name`, but keeps the result in one argument and does not expand `*`. | A path containing a variable; leave a wildcard outside quotes if it should expand. |
| `\*` | Escapes the next character outside quotes. | One special character. |

Double quotes prevent word splitting and globbing but still allow some expansions such as `$name`, `$(command)`, and `$((arithmetic))`. A single-quoted string cannot directly contain another single quote; you can close the quote, escape the quote, and reopen it:

```sh
printf '%s\n' 'don'\''t split this text'
```

In a script, `"$100"` does not refer to a variable named `$100`: the shell reads `$1` and appends the two characters `00`. To append `00` to the first argument, write `"${1}00"`; to print the literal text `$100`, use single quotes.

For a filename or variable value, use `"$value"`. `printf '%s\n' "$value"` prints data predictably; `echo` differs between implementations and may treat some strings as options or escapes.

## Script arguments need preserved boundaries

`$1`, `$2`, and so on are positional parameters; `${10}` is the clear way to refer to the tenth argument. `$#` counts arguments, `$0` contains the script name, `$?` contains the last command's status, and `$$` is the shell's process ID. `shift` removes the first argument and shifts the rest to the left.

When forwarding every argument, use `"$@"`:

```sh
some_command -- "$@"
```

Use `--` only when the command supports it. `"$@"` recreates every original argument as a separate argument, including paths with spaces and empty arguments. Unquoted `$@` may split a value into several words and expand wildcards. `"$*"` combines all arguments into one string, so it is not a replacement for `"$@"`.

Save a status before running another command:

```sh
if important_command; then
    printf '%s\n' 'success'
else
    status=$?
    printf 'command failed: %s\n' "$status" >&2
    exit "$status"
fi
```

Each program defines its own status. Usually `0` means success, but `grep` returns `1` when it finds no match and uses another status for read or syntax errors. Use the command's documentation to distinguish “not found” from “could not read,” rather than treating every nonzero value as the same kind of failure.

## Standard output, standard error, and redirection order

A process commonly reads input from file descriptor 0, writes normal output to 1, and writes errors to 2. A pipeline `a | b` connects `a`'s stdout to `b`'s stdin; stderr does not automatically enter the pipeline.

```sh
command >result.txt 2>&1
command 2>&1 >result.txt
```

These commands differ. In the first, stdout is redirected to the file, then stderr is connected to wherever stdout points — the same file. In the second, stderr is connected to the original stdout before stdout is redirected, so errors still go to the terminal. Redirection order is part of the behavior, not just formatting.

## How can a pipeline hide or preserve errors?

By default, a pipeline's status is the status of its last command. Thus:

```bash
producer | transformer | consumer
```

can return `0` if `consumer` succeeds even though `producer` failed. In Bash, `set -o pipefail` makes the pipeline return nonzero when a component fails; its status is that of the rightmost failing command. `pipefail` does not undo data already written by earlier commands and is not available in every `/bin/sh`.

Do not treat `set -e` as a complete error-checking mechanism. Its behavior depends on whether a command appears in `if`, `while`, `&&`, `||`, a pipeline, or a function. For steps that delete, overwrite, or publish data, write an explicit check and decide what each status means.

## Command substitution and subshells

`value=$(command)` puts a command's stdout into a value; Bash removes trailing newlines. This is not suitable for preserving a binary file or an arbitrary list of paths. Avoid `$(ls)` to collect filenames: names may contain newlines, and the shell needs to receive each filename as a separate argument. Use correctly quoted globs, `find -print0`/`xargs -0`, or `find -exec`, depending on the task.

`(cd "$directory" && command)` runs in a subshell; changes to its directory or variables do not change the parent shell. `cd "$directory" && command` in the same shell preserves the directory change if it succeeds. A dot `.` sources a file: its code runs in the current shell and can change the environment; source only trusted files.

A here document `<<EOF` sends multiple lines to stdin and usually still expands variables; `<<'EOF'` keeps the content literal. Quote the marker based on whether the content should expand.

## Check your understanding

**Does `grep $pattern file` guarantee that `grep` receives `$pattern` unchanged?** No. Quote `"$pattern"` to preserve it as one argument; use single quotes around a literal pattern.

**Why is `"$@"` different from `"$*"`?** The first preserves each argument; the second combines them into one argument.

**Does `a | b` fail if `a` fails but `b` returns zero?** Not necessarily. Bash needs `pipefail` or separate status handling.

**Are `2>&1 >file` and `>file 2>&1` equivalent?** No. Redirections are applied from left to right.

## Read next

[Reliable Shell Scripts: Quoting, Errors, and Cleanup](../shell-scripting-reliability/) applies these rules to input checks, status handling, temporary files, and signals.

## References

- [Bash Reference Manual: quoting](https://www.gnu.org/s/bash/manual/html_node/Quoting.html), [shell expansions](https://www.gnu.org/s/bash/manual/html_node/Shell-Expansions.html), and [special parameters](https://www.gnu.org/s/bash/manual/html_node/Special-Parameters.html)
- [Bash Reference Manual: pipelines](https://www.gnu.org/s/bash/manual/html_node/Pipelines.html) and [redirections](https://www.gnu.org/s/bash/manual/html_node/Redirections.html)
