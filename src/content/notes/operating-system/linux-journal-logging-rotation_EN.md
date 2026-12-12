---
title: "Linux logs: the journal, syslog, and log rotation"
category: "Operating System"
tags: ["linux", "logging", "journalctl"]
description: "Find the actual log source, filter records with a purpose, and manage storage without losing evidence needed for an investigation."
updated: 2026-10-28
translationKey: "operating-system/linux-journal-logging-rotation"
---

Logs help only when we know who wrote them, where they are stored, and whether the system still retains them. A Linux machine may use the systemd journal, a syslog daemon, application-specific files, or all three. Do not start by guessing a fixed path.

## Find where a message is written

On a systemd machine, `systemd-journald` receives messages from the kernel, systemd services, and programs that use supported logging interfaces. Use `journalctl` to read the journal. A syslog daemon such as rsyslog or syslog-ng may receive or forward messages and write files; an application may also write its own files. Therefore `/var/log/syslog`, `/var/log/messages`, and `/var/log/auth.log` are not guaranteed paths on every distribution.

Start by identifying the actual service and logger. `systemctl status service-name` shows its state and some recent output; `journalctl -u service-name` queries the journal by unit. If a message is missing, inspect the application's logging configuration, the syslog daemon, the service configuration, and any forwarding destination. A process may send a message to the journal without the unit metadata attached to output collected directly by systemd; filtering by unit can then miss it.

Syslog classifies messages by **facility** (a source or group such as kernel, auth, or mail) and **severity** (urgency). The journal stores structured fields and metadata collected by systemd. `PRIORITY` uses the same numeric scale as syslog: 0 is most urgent and 7 is debug. A facility identifies a kind of source; it does not prove the source's identity. Application-provided content still needs to be evaluated within its trust boundary.

## Filter for the question you are asking

- `journalctl -b`: all messages from the current boot.
- `journalctl -b -1`: the previous boot, if those records are still retained.
- `journalctl --list-boots`: list boot IDs and the time ranges for which records remain.
- `journalctl -k -b`: kernel messages from this boot.
- `journalctl -u ssh.service --since "2026-10-28 10:00" --until "2026-10-28 10:30"`: one service over a time range.
- `journalctl -p 0..4`: filter from emergency through warning.
- `journalctl -f -u service-name`: follow new messages from a service.
- `journalctl -o verbose -n 1`: inspect the structured fields of one record.

When comparing logs from different machines, record the time zone or normalize times to UTC. Read a few lines before and after the failure: the last message often describes where the failure was detected, not its original cause. Use request IDs, PIDs, boot IDs, or application fields to connect records from one operation.

## The journal may be lost at reboot or retained on disk

`journald.conf` controls `Storage=`. `volatile` writes under `/run/log/journal`, so the data disappears at reboot. `persistent` prefers `/var/log/journal`; `auto` selects persistent storage when that directory exists; `none` disables journal storage, though other forwarding configured separately may still work. Defaults and directory setup depend on the systemd version, packaging, and machine configuration; inspect the actual host rather than inferring behavior from its distribution name.

Check current use with `journalctl --disk-usage`. `SystemMaxUse=` and `SystemKeepFree=` limit journal storage on a regular file system; `RuntimeMaxUse=` and `RuntimeKeepFree=` apply to runtime storage. `SystemMaxFileSize=` and `RuntimeMaxFileSize=` affect when journal files rotate, while `MaxRetentionSec=` sets an age limit. Size and retention are different policies: one limits space, the other limits how long records are kept.

To shrink storage manually, `journalctl --vacuum-size=...` or `--vacuum-time=...` removes archived journal files. The active file is not necessarily removed in that pass, so final usage may differ from the requested number. Combine `--rotate` with vacuuming to archive active files before cleanup. Vacuuming deletes old data and may remove evidence needed for an investigation; define a retention policy first, then vacuum only when the consequences are understood.

## File logs and logrotate

For file logs, `logrotate` commonly renames the current file, creates a replacement, then compresses or deletes old copies according to a schedule and retention policy. The process writing the file needs to be told to reopen it; a post-rotation hook often does this. If the file is only renamed and the process is not notified, it may keep writing to the old inode.

`copytruncate` copies a file and then truncates the open file, avoiding the need for the process to reopen it, but a small window can lose new data. It is a trade-off, not the safest default for every application. Prefer an application-supported reopen or rotation method when available, check the hook and ownership/mode of the new file, and verify that the process writes to the expected file.

If `df` shows a file system still in use but `du` cannot find the space, a process may hold an open descriptor to an unlinked file. Find the open descriptor and have the service close or reopen the file through its supported mechanism; do not blindly delete more logs.

## Centralized logs and trust boundaries

Forwarding logs to a central host helps preserve records if the source host fails and makes it easier to compare services. But encryption in transit protects the connection; it does not prove that the source process did not write a false message or that the sending host was uncompromised. When logs contain sensitive data, restrict readers, choose retention deliberately, protect transport, and keep passwords, tokens, and secrets out of messages.

## Check your understanding

**Does `journalctl -b -1` guarantee that the previous boot is available?** No. The journal may be volatile, or retention may already have removed the records.

**Will `journalctl --vacuum-size=1G` always make total journal usage exactly 1 GB?** Not necessarily. Active files are not removed like archived files, and limits are applied through journal file management.

**Is renaming a log file enough to make a process write to the new file?** No. It may keep its file descriptor to the old file until it is told to reopen.

**Does the absence of output from `journalctl -u service` prove the service wrote no logs?** No. A message may have used another path or lacked unit metadata.

## Read next

[Logs, time, and scheduled jobs on Linux](../linux-logs-time-jobs/) explains clocks and schedulers. For records related to a login, see [Linux users, groups, permissions, and PAM](../linux-users-permissions-pam/).

## References

- [systemd-journald](https://www.freedesktop.org/software/systemd/man/latest/systemd-journald.service.html)
- [journald.conf: storage and limits](https://www.freedesktop.org/software/systemd/man/latest/journald.conf.html)
- [journalctl](https://www.freedesktop.org/software/systemd/man/latest/journalctl.html)
- [logrotate manual](https://man7.org/linux/man-pages/man8/logrotate.8.html)
