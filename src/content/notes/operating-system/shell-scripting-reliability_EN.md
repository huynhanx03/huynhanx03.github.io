---
title: "Reliable shell scripts: quoting, errors, and cleanup"
category: "Operating System"
tags: ["linux", "shell scripting", "automation"]
description: "Write scripts with explicit error checks, quoting, and cleanup; avoid traps in automated execution."
updated: 2026-10-28
translationKey: "operating-system/shell-scripting-reliability"
---

A log inspection job must distinguish three outcomes: matching error lines, no matching lines, and failure to read the log. Treating the last two as “no errors” can report a healthy system while the job has lost access to its input. A reliable script begins by defining those input, output, and failure contracts.

This article uses Bash for `pipefail` and the trap example. Outputs below are predictions from shell rules, not a recorded execution. [Quoting and pipelines](/en/notes/operating-system/shell-quoting-exit-status-pipelines/) provides the argument and stream background.

## Choose the interpreter before the options

```bash
#!/usr/bin/env bash
set -u
set -o pipefail
```

The shebang applies when the kernel executes the file directly; the file needs read and execute permission, for example `chmod 700 script` when only its owner should run it. Invoke it as `./script` or by full path; use just `script` only when its directory is in `PATH`. `env bash` locates Bash using `PATH`, so convenience introduces a dependency on the caller's environment. Running `sh script` selects `sh`; the shebang does not switch it to Bash. Do not assume `/bin/sh` is Bash or supports every Bash option.

`-u` detects many uses of unset variables; `${1:-}` supplies a default for an optional parameter instead of accessing a nonexistent `$1`. `pipefail` makes the pipeline status the rightmost nonzero component status, or zero when all succeed. It does not undo writes.

You can add `set -e`, but context matters. Failure in an `if` condition, many positions in `&&`/`||`, or before the last pipeline command does not trigger the same exit behavior. In particular, invoking a function as an `if` condition can suppress `-e` throughout its body. Check status explicitly at steps that decide what happens to data; `set -euo pipefail` cannot replace error design. [bash(1): set](https://man7.org/linux/man-pages/man1/bash.1.html) documents these exceptions.

## Keep arguments as data

Suppose a script receives exactly two arguments: `"logs/app west.log"` and the empty string `""`. `"$@"` passes exactly those two arguments to a child command. Unquoted `$@` may split the path and discard the empty argument. `$#` counts arguments, `$0` identifies the script, and `$1` and `$2` access individual values. `shift` discards the first argument and advances the rest; only shift while `$#` is greater than zero.

```bash
if [ "$#" -ne 1 ]; then
    printf 'usage: %s LOGFILE\n' "$0" >&2
    exit 2
fi
logfile=$1
```

`[` is a command, commonly a builtin, so whitespace separates its arguments and `]` must be its final argument. `=` compares strings; `-eq` compares integers: `01` and `1` differ as strings but are equal numerically. Validate arbitrary input as numeric before numeric comparisons. `-f`, `-d`, and `-r` check for a regular file, directory, and readability. A successful permission check does not guarantee a later operation succeeds if state changes between them.

To iterate through a directory with Bash's default settings:

```bash
for file in "$directory"/*.log; do
    [ -e "$file" ] || continue
    process_one "$file" || exit 1
done
```

Quote the directory but leave `*.log` outside quotes so it remains a glob. Bash normally leaves an unmatched pattern literal; `-e` skips that value. This example processes existing files and does not detect dangling symbolic links. `nullglob` and `failglob` change empty-match behavior. Use `--` when a command supports it to keep names beginning with `-` from becoming options.

Do not collect filenames into a string with `$(ls ...)`; names can contain spaces and newlines. With GNU `find` and `xargs`, NUL delimiters preserve name boundaries:

```bash
find ./logs -type f -name '*.log' -print0 | xargs -0 -r file --
```

Here `-r` is a GNU extension that avoids invoking `file` for empty input. Alternatively, `find ./logs -type f -name '*.log' -exec file -- {} +` batches names within the system's argument limit. Tools may still fail; correct argument delivery does not guarantee successful processing.

## Follow status before it gets overwritten

Suppose GNU grep reads a log looking for `ERROR`:

```bash
if grep -e 'ERROR' -- "$logfile"; then
    printf '%s\n' 'matching lines were printed'
else
    status=$?
    case "$status" in
        1) printf '%s\n' 'no matching lines' ;;
        *) printf 'cannot inspect log (status %s)\n' "$status" >&2
           exit "$status" ;;
    esac
fi
```

This deliberately avoids `-q`: we want matching lines printed and do not want quiet mode, which can report success once a match is found even if an error also occurs. Inside `else`, `status=$?` must precede other logging commands. If `grep` returns 2 but we first run `printf 'checking...\n'`, `$?` usually becomes printf's zero status; the original error evidence is replaced.

`if` branches on zero versus nonzero status. `case` branches on string patterns. `a && b || c` is not fully equivalent to `if a; then b; else c; fi`: if `a` succeeds and `b` fails, `c` still runs. `while command; do ...; done` checks status on each iteration; `for` walks expanded values. These are different loop models.

`case` is often clearer than a chain of `elif` branches when classifying options or command names:

```bash
case ${1:-} in
    --help) show_help; exit 0 ;;
    --output=*) output=${1#--output=} ;;
    *) printf 'unknown option: %s\n' "${1:-}" >&2; exit 2 ;;
esac
```

Quote data after the shell selects a branch; the pattern before `)` is deliberately matched, so `*` there means a wildcard.

## Temporary files need a lifecycle

A job may hold intermediate output before publishing it to stdout. The example creates a private directory, writes a report there, and removes it when the shell exits. Assume GNU `mktemp`, Bash, text log input, and a trusted parent directory `/tmp` with conventional permissions.

```bash
#!/usr/bin/env bash
set -u
if [ "$#" -ne 1 ]; then
    printf 'usage: %s LOGFILE\n' "$0" >&2
    exit 2
fi
workdir=$(mktemp -d /tmp/log-report.XXXXXX) || exit 1
cleanup() {
    rc=$?
    trap - EXIT
    rm -rf -- "$workdir"
    exit "$rc"
}
trap cleanup EXIT
trap 'exit 130' INT
trap 'exit 143' TERM

if grep -e 'ERROR' -- "$1" > "$workdir/report"; then
    :
else
    rc=$?
    [ "$rc" -eq 1 ] || exit "$rc"
fi
cat -- "$workdir/report" || exit 1
```

Follow the state: after `mktemp`, `workdir` names a newly allocated private directory. Before `grep`, the shell opens `report`. No matches produce status 1, which is accepted, and an empty file is a valid report. An unreadable log produces an error status that reaches `exit`, triggering cleanup. `cleanup` saves the original status before `rm`, so successful removal cannot turn a failed job into success. If `cat` fails to write stdout, the script exits nonzero and still cleans up.

The `INT` and `TERM` traps exit using the conventional Linux status of 128 plus the signal number; `EXIT` centralizes cleanup. `$workdir` in the function is expanded when the function runs. Its value comes only from successful `mktemp`, not an arbitrary caller-supplied path. `mktemp -u` merely generates a name without creating anything and cannot replace secure allocation. [GNU mktemp](https://www.gnu.org/software/coreutils/manual/html_node/mktemp-invocation.html) explains this distinction.

Cleanup has limits: `SIGKILL`, power loss, and a kernel crash give the shell no opportunity to run a trap; removal failures may leave files behind. Replacing `$workdir` with an arbitrary configuration path does not preserve the safety of `rm -rf`. A temporary name based on `$$` is predictable and another process can claim it first. Traps are not transactions: data already sent over the network or written elsewhere is not rolled back. [Bash builtins](https://www.gnu.org/s/bash/manual/html_node/Bourne-Shell-Builtins.html) describes trap lifecycles.

## The executing shell determines which state survives

`(cd "$directory" && process_one)` changes directory in a subshell; the parent keeps its original working directory. `&&` prevents the command from running in the wrong directory when `cd` fails. By contrast, `. ./config.sh` executes code in the current shell and can change variables, options, and directory. Source only trusted code.

`exec command` replaces the shell on success; execution does not return to the script. Do not expect an `EXIT` trap to clean up after the replacement program finishes: the shell has been replaced. This is useful for wrappers or a container's main process when the shell has no remaining cleanup responsibility.

`value=$(command)` captures stdout and removes all trailing newlines; it does not preserve an arbitrary binary file. A here document `<<EOF` supplies text to stdin and still expands `$variable`; `<<'EOF'` keeps its contents literal. `IFS= read -r line` reads a line without trimming surrounding whitespace or interpreting backslashes; EOF, a final line without a newline, and oversized input still need deliberate handling. `basename`, `sed`, and `awk` help select names, transform text, and filter fields; simple integer arithmetic can use `$((...))` instead of invoking `expr` for each calculation.

If command-substitution output determines the next branch, check its status immediately: `value=$(command)` normally receives the command's status, but a later assignment or command can make `$?` stop describing the operation you meant to check. Stdout is kept in memory; stderr still goes to its current destination unless redirected. Do not use substitution to transport an arbitrary list of filenames: newline delimiters cannot distinguish a filename containing a newline from the boundary between names.

## Reruns, overlapping runs, and tool choice

If a job creates three files and fails on the fourth, the next run must know whether to keep, replace, or remove the first three. Step logs and exit status support diagnosis; a lock prevents two instances from modifying state together but does not create idempotency. Define the desired state before adding retries. For nested data, transactions, branching retries, or complex Unicode rules, use Python/Go/Rust and a suitable parser instead of parsing JSON with regular expressions. Shell works well when composing programs that already perform their tasks well.

## Change one condition

**1. The log does not exist.** Does the report print “no matching lines” and return zero? No. `grep` returns an error other than 1, the script preserves that failure and removes its directory. A missing report differs from a valid empty report.

**2. Insert `printf 'finished\n'` at the start of `else`, before `rc=$?`.** What goes wrong? The saved status belongs to `printf`, not `grep`. Save first, then log.

**3. Replace `cat` with `exec cat` to save a process.** Who removes the directory after a successful `cat`? There is no remaining shell to execute the `EXIT` trap. Keep the shell for cleanup or assign directory management elsewhere.

**4. The job receives `SIGKILL` after producing its report.** Can it promise no temporary files remain? No. The trap cannot run; a separate stale-file policy is needed if operations require that guarantee.

## Sources

- Brian Ward, *How Linux Works*, 3rd ed., chapter 11, pp. 291–313: quoting, arguments, status, tests, loops, command substitution, temporary files, here documents, exec, and subshells. Examples are newly constructed with explicit error handling, rather than translations of the chapter.
- [Bash command substitution](https://www.gnu.org/s/bash/manual/html_node/Command-Substitution.html) — stdout capture and trailing newline removal.
- Linked GNU/Bash documentation was checked on 2026-10-28. Illustrative commands were not executed during this editorial pass.
