---
title: "The shell, streams, and pipelines on Linux"
category: "Operating System"
tags: ["linux", "shell", "pipeline", "stdin"]
description: "Understand how a shell coordinates processes, the three standard streams, redirection, and pipes."
updated: 2026-10-28
translationKey: "operating-system/shell-streams-and-pipelines"
---

A shell is a program that accepts commands, parses their syntax, and starts processes; it is not the kernel. Bash, zsh, and `/bin/sh` have different syntax and capabilities. `cd` is usually a built-in because the shell must change its own working directory. If `cd` ran only in a separate child process, changing that child's directory would not change the parent shell's directory.

## The three standard streams

Each process commonly starts with file descriptor 0 for stdin, 1 for stdout, and 2 for stderr. They often point to a terminal, but the shell can redirect them to a file, pipe, or another object before starting a command.

If you run `cat` without a filename, it reads from stdin and copies the data to stdout. In a terminal, Ctrl-D on an empty line reports EOF to the read; it is not a signal. Ctrl-C usually makes the terminal send `SIGINT` to the foreground process group. Because these actions do different things, a program waiting for input may react differently from one that needs to be interrupted.

```sh
command < input.txt > output.txt 2> errors.log
```

`>` opens a destination for writing and commonly truncates an existing file just before the command starts; `>>` appends. Using the wrong one can lose data. `2>&1` copies stdout's current destination to stderr, so order matters:

```sh
command >all.log 2>&1   # stdout and stderr go to the same file
command 2>&1 >out.log   # stderr remains at the original stdout destination
```

Read `2>&1` as “make descriptor 2 point where descriptor 1 points right now,” not as “always merge all output from now on.”

## Pipelines

```sh
grep "ERROR" app.log | sort | uniq -c
```

A pipe connects the left process's stdout to the right process's stdin. The kernel maintains a bounded buffer; if the consumer is slow, the producer may block. Commands in a pipeline are usually separate processes, and the shell waits for them and collects their statuses according to its rules.

Pipelines make it easy to combine small tools, but quoting, exit status, and empty input need attention. By default, Bash returns the status of the last command in a pipeline. With `set -o pipefail`, the status is that of the rightmost nonzero command, or zero if every command succeeds. A pipeline can pass zero bytes and still exit successfully; content and status answer different questions.

To inspect an unfamiliar pipeline, run each stage on a small sample, check what it receives and emits, then combine the stages. `head` or `less` may limit what a person sees, but piping into a tool does not automatically make that tool process only a small amount of input.

## Quoting and expansion

Before running a command, a shell may expand variables, globs, command substitutions, and split words. `"$file"` usually preserves spaces in a path value; unquoted `$file` may undergo word splitting and glob expansion. Single quotes preserve their contents literally according to shell rules.

Do not concatenate untrusted input into a shell command string. In application code, use a process API that accepts a separate argument vector; in scripts, quote variables and validate input.

## Exit status

Exit status 0 usually means success; a nonzero value indicates another result or an error according to the program's contract. `&&` runs the next command only if the previous one succeeded; `||` selects an error branch. Check stderr and the exit code instead of relying only on printed output. A warning may describe a problem while the program continues; an error may stop the command. When many messages appear, addressing the first error often resolves the cascading ones.

## Trace a pipeline through its descriptors

For `grep ERROR app.log | sort > result.txt 2> sort.err`, the shell opens the destination for `sort`, creates a pipe, and starts the commands. `grep` writes matching lines to one end; `sort` reads from the other and writes results to `result.txt`. Only `sort`'s stderr goes to `sort.err`; `grep`'s stderr keeps its original destination. If `grep` finds no lines, `result.txt` may be empty while `sort` still succeeds. If the search step's failure matters, check the whole pipeline with `pipefail`.

## Summary

- A shell parses commands and starts processes; the kernel manages those processes.
- stdin, stdout, and stderr are file descriptors that can be redirected.
- A pipe connects streams through a kernel buffer; intermediate failures can be hidden without configuration.
- Quoting prevents unwanted shell splitting and expansion.
- Exit status is part of a command's contract.
- Terminal EOF and an interrupt signal are different events.

## Check your understanding

**Is `cd` a child process changing the shell's directory?** It is usually a built-in that changes the current shell's state.

**Does `2>&1` mean the same thing in every position?** No. Redirection order affects which destination is copied.

**Does a pipe pass a file directly between programs?** No. It connects streams through a kernel buffer.

**Are `command >out 2>&1` and `command 2>&1 >out` equivalent?** No. In the second form, stderr copied stdout's old destination before stdout changed to `out`.

**Does an empty output file prove that a pipeline failed?** No. It may mean there were no matching lines; inspect both status and content.

## Read next

A shell script is a program with variables, conditions, and failure paths; it needs more care than an interactive one-liner.

## Sources

- Brian Ward, *How Linux Works*, 3rd ed., Chapter 2, pp. 12–15 and 28–30: the shell, standard streams, pipelines, redirection, and error messages.
- [Bash manual: redirections](https://www.gnu.org/software/bash/manual/html_node/Redirections.html) and [pipeline execution](https://www.gnu.org/software/bash/manual/html_node/Pipelines.html).
