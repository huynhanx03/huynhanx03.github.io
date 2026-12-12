---
title: "grep, sed, awk, and Stream-Oriented Text Processing"
category: "Operating System"
tags: ["linux", "command-line", "text-processing"]
description: "Choose tools for filtering, substitution, and columns; understand basic regular expressions and the limits of text pipelines."
updated: 2026-10-29
translationKey: "operating-system/gnu-text-tools-and-regular-expressions"
---

Unix commonly combines small programs through stdin and stdout. `grep` selects lines, `sed` transforms a stream, and `awk` processes records and fields. These tools also illustrate a useful working method: start with a small question, choose a tool with clear inputs and outputs, then inspect each stage.

## Filter with grep

`grep -n` adds line numbers, `-i` ignores case, `-v` inverts the match, and `-E` uses extended regular expressions. A regex describes a text pattern; it does not understand nested syntax such as JSON, HTML, or programming languages.

Regex characters may also have meaning to the shell, so quote the pattern: `grep -E 'error|failed' app.log`. Use `-F` for a literal string, avoiding unnecessary regex behavior.

With GNU `grep`, the exit status reports the search result: `0` means at least one line matched, `1` means no line matched, and `2` normally indicates an error such as an unreadable file. “No match” is an ordinary result; it does not mean the file was read incorrectly. If you use `grep` in a script with `set -e`, handle an intentional no-match case explicitly; [the note on status and pipelines](/en/notes/operating-system/shell-quoting-exit-status-pipelines/) explains how a nonzero command status can stop a script.

## Transform with sed

`sed 's/old/new/g'` replaces matches on each line. By default, sed processes line by line, so multiline patterns need an appropriate option or approach. `sed -i` edits a file in place and differs between GNU and BSD; make a backup or write to a new file when data matters.

## Fields with awk

Awk splits each line into fields using a separator, whitespace by default. `$1` and `$2` are fields; `$0` is the full line. Filter with a condition and print the result, for example `awk '$3 > 100 { print $1, $3 }'`. If data contains quoted commas or multiline fields, a proper CSV parser is safer than default awk behavior.

Starting with GNU `awk` 5.3, `gawk --csv` can read CSV using rules that account for quoted fields and commas inside a field. This is an implementation-specific feature; not every program named `awk` has the option. When CSV mode is enabled, do not set `FS` or `RS` as you would for ordinary text records: CSV mode determines field and record boundaries itself.

## Follow a log from filtering to counting

Suppose `service.log` contains these four lines. We want to inspect warnings and errors, redact a token before sharing the log, and then count errors separately.

```text
10:02 INFO worker=2 api started
10:03 ERROR worker=2 token=ab12 database unavailable
10:04 WARN worker=2 retry in 1s
10:05 ERROR worker=1 disk full
```

First, `grep` selects lines where the status is a separate word:

```sh
grep -nE '(^|[[:space:]])(ERROR|WARN)([[:space:]]|$)' service.log
```

For this exact input, the expected output is:

```text
2:10:03 ERROR worker=2 token=ab12 database unavailable
3:10:04 WARN worker=2 retry in 1s
4:10:05 ERROR worker=1 disk full
```

`-n` adds line numbers; `-E` enables grouping and alternation with `ERROR|WARN`. The `[[:space:]]` boundaries keep the pattern from matching a longer word such as `ERROR_CODE`. Single quotes let the shell pass the pattern to `grep` without interpreting its characters first.

To redact a token while leaving the original log untouched, `sed` can produce a transformed stream:

```sh
sed -E 's/(token=)[^[:space:]]+/\1[REDACTED]/g' service.log
```

For the assumed data, the expected output is:

```text
10:02 INFO worker=2 api started
10:03 ERROR worker=2 token=[REDACTED] database unavailable
10:04 WARN worker=2 retry in 1s
10:05 ERROR worker=1 disk full
```

`sed` prints all four lines to stdout and does not edit the input file here. The pattern handles a token with no whitespace, so it is not reliable secret redaction for every log format; `sed -i` also edits in place and its syntax differs between GNU and BSD versions.

Finally, `awk` uses the second field to count errors and prints the time and worker:

```sh
awk '$2 == "ERROR" { errors++; print $1, $3 }
     END { print "error_count", errors + 0 }' service.log
```

For the assumed data, the expected output is:

```text
10:03 worker=2
10:05 worker=1
error_count 2
```

By default, `awk` treats a line as a record and runs of whitespace as field separators, so `$1` is the time, `$2` the log level, and `$3` the worker. The `END` block runs after all input is read; `errors + 0` prints zero when no error line was found.

The three commands answer different questions: `grep` selects lines by pattern, `sed` changes text in a stream, and `awk` applies conditions to fields and summarizes state. They can be connected with pipes, but each step understands only the structure we have described. If the format changes — for example, logs become JSON or CSV with commas inside quoted strings — use a parser for that format instead of stretching a regex further.

## Keep pipelines inspectable

A pipeline should have clear steps and handle encoding and read errors. `sort`, `uniq`, `cut`, `tr`, `head`, and `tail` help with common operations, but line-oriented commands do not replace a schema-aware parser. With arbitrary filenames or binary data, do not assume input consists of clean text lines.

## Choose tools to find and inspect data

`find /var/log -name '*.log' -print` walks the filesystem at the time it runs. `find` can filter by name, type, age, or other attributes; quote patterns so the shell does not expand them first. `locate app.conf` commonly searches a prebuilt index, so it is fast but may not include a new file or may still mention a path that has been removed.

`head file` reads the beginning, while `tail file` reads the end; `tail -n 50` changes the number of lines. `sort` orders text according to the current locale, while `sort -n` uses numeric order and `sort -r` reverses the order. `uniq -c` only combines adjacent identical lines, so it is commonly used as `sort | uniq -c`. `diff -u old new` shows changed regions with context, which is useful for sharing or reviewing edits.

`file path` guesses a format from contents and metadata; this is a tool's classification, not a security validation or proof that every byte is valid. `less` displays output by page, supports forward/backward search, and exits with `q`; on a minimal system without `less`, try `more`.

## Use documentation and read errors as data

`man ls` opens reference documentation. A name may have multiple pages: `man 1 passwd` documents the command, while `man 5 passwd` describes the file format. `man -k sort` searches by keyword; `command --help` often gives a concise option summary; `info command` may contain longer documentation; packages may also put documentation under `/usr/share/doc`.

When a command fails, read the message as **program → path/resource → reason**. `No such file or directory` may mean one path component is missing; `Not a directory` means an intermediate component is an ordinary file; `Permission denied` points to permissions or policy; `No space left on device` can mean blocks or inodes are exhausted; `Segmentation fault` usually means the program accessed memory incorrectly, not that the shell syntax was wrong. Investigate the first error first because later messages may cascade from it. A warning identifies a condition of concern while the process may continue.

## Distinguish the pattern language

The shell applies globs to file names before the command runs; `grep`, `sed`, and `awk` interpret regular expressions in content. For example, `*.log` may become a list of paths in the shell, while `'.*\.log'` is a pattern `grep -E` matches against each line. Quoting does not make the two pattern languages equivalent; it controls what the shell may interpret.

## Check your understanding

**Is regex a general parser for every nested format?** No.

**When is `grep -F` appropriate?** When searching for a literal string.

**Does default awk correctly parse quoted CSV?** No.

**Why is `sort file | uniq -c` commonly useful, while `uniq -c file` may miss a group?** `uniq` only combines identical adjacent lines; `sort` places equal lines next to one another first.

**Does `locate` failing to find a new file prove it does not exist?** No. Its index may be out of date; `find` scans the tree at runtime.

**Does `Permission denied` always mean the final file lacks read permission?** No. A parent directory may lack traversal permission, the process may have a different identity, or a policy/mount may be involved.

**If no line contains `ERROR` or `WARN`, what status does GNU `grep` return?** `1`: no line matched. That is not a read error; status `2` normally reports a real error. A script can treat “no warnings” as an ordinary branch.

**Can `awk -F,` correctly read a CSV field containing `"disk full, retry later"`?** No. The comma inside quotes belongs to the same field, and CSV can also contain newlines inside a field. Use `gawk --csv` if the installed version and environment support it, or use an appropriate CSV library.

## Further reading

Archive tools are often connected in pipelines too; distinguish archiving, compression, and encryption.

## Sources

- Brian Ward, *How Linux Works*, 3rd ed., Chapter 2, pp. 19–21 and 26–30: `grep`, `less`, `find`, `locate`, `head`, `tail`, `sort`, `diff`, `file`, help pages, and error diagnosis.
- [GNU Grep manual: regular expressions](https://www.gnu.org/software/grep/manual/html_node/Regular-Expressions.html) and [exit status](https://www.gnu.org/s/grep/manual/html_node/Exit-Status.html) — `-E` syntax and statuses 0/1/2.
- [GNU sed manual: substitution command](https://www.gnu.org/software/sed/manual/sed.html#The-s-Command) — how `s/regexp/replacement/flags` works.
- [GNU Awk manual: default field splitting](https://www.gnu.org/software/gawk/manual/html_node/Default-Field-Splitting.html), [CSV records](https://www.gnu.org/software/gawk/manual/html_node/Comma-Separated-Fields.html), and [feature history](https://www.gnu.org/software/gawk/manual/html_node/Feature-History.html) — default whitespace and CSV mode introduced in gawk 5.3.
- [GNU Coreutils manual](https://www.gnu.org/software/coreutils/manual/coreutils.html) and [GNU Bash manual](https://www.gnu.org/software/bash/manual/bash.html).
