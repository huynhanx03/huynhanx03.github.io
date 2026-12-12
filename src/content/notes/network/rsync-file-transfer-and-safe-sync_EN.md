---
title: "rsync: File Transfer and Safe Directory Sync"
category: "Network"
tags: ["network", "rsync", "file transfer", "synchronization"]
description: "Distinguish copying from synchronization, understand trailing slashes, dry runs, --delete, and safeguards when using rsync."
updated: 2026-10-29
translationKey: "network/rsync-file-transfer-and-safe-sync"
---

`rsync` is useful when you need to transfer a directory tree repeatedly and want to avoid resending unchanged data. It can run between two directories on one machine, over a remote shell such as SSH, or by connecting directly to an rsync daemon. Both machines need the `rsync` program; with `user@host:path`, the remote program runs as the SSH account. A daemon exposes configured modules and policies; it does not simply share every file readable by an SSH account.

## Basic command

```sh
rsync -a source/ user@host:/srv/backup/
```

Both ends need `rsync`. With `user@host:path`, the source machine typically invokes `rsync` on the destination through SSH. If the remote side reports that `rsync` cannot be found, install it there or specify its path with `--rsync-path`.

`-a` is archive mode. It is useful for copying directory trees while preserving commonly needed properties such as subdirectories, symbolic links, timestamps, permissions, groups, and owners. Do not assume `-a` preserves every kind of metadata: hard links, ACLs, extended attributes, sparse files, and some special devices may require additional options or privileges. Check the manual for the installed version before treating rsync as a complete metadata backup.

Rsync uses a delta-transfer algorithm to reduce the data sent when the destination already contains content similar to the source. By default, its quick check decides whether file contents need updating based on size and modification time. `--checksum` makes rsync read both sides' contents to decide whether a file needs updating; this comparison is separate from the checksum rsync normally uses to verify each file transferred in a run. A checksum does not prove that a backup has multiple versions or can recover after source deletion.

## How delta transfer works

When a file needs updating and both ends use delta mode, the receiver (which has the old destination file) divides that file into fixed-size blocks and sends a signature for each block to the sender. The sender scans the source file and uses a weak checksum that can be updated cheaply as a one-byte window moves, looking for matching blocks. A stronger checksum checks a candidate match. Because the search can start at any offset, an old region can still be found after bytes have been inserted near the beginning.

The sender then describes how to assemble the new file: references to reusable old blocks interleaved with literal bytes that were not found in the destination. The receiver reads the referenced regions and writes them with the new data into a temporary file. Delta transfer can therefore reduce network bytes when versions are similar, but it does not eliminate disk work: the receiver still reads the basis file and builds the replacement. If the files differ substantially, savings shrink; for two local paths, rsync normally defaults to sending the whole file unless delta mode is enabled. Checksum details can vary by version and protocol negotiation; this is the mechanism, not a promise about one fixed digest algorithm ([rsync algorithm report](https://rsync.samba.org/tech_report/), [rsync(1)](https://download.samba.org/pub/rsync/rsync.1)).

## Choose a transport: remote shell or daemon

A single colon uses a remote shell, usually SSH: `host:path` or `user@host:path`. A double colon or an `rsync://host/module/path` URL connects directly to a daemon and one of its configured modules; its default port is usually TCP 873. A daemon module password provides authentication according to its configuration, not transport encryption. On an untrusted network, direct daemon traffic can be observed; use SSH, an SSH tunnel, or suitable TLS configuration such as `rsync-ssl`.

SSH protects the stream and authenticates the server when its host key is checked correctly. It does not by itself limit which remote files the account can modify: Unix permissions, SSH configuration, and any server-side command restrictions still define that access. A daemon has separate module policies, but its modules, permissions, and allowed client networks also need limits.

## A trailing slash changes the destination layout

```sh
rsync -a project  host:/backup/
rsync -a project/ host:/backup/
```

Assume `/backup/` already exists as a directory. The first command creates `/backup/project/...`; the second copies the contents of `project` directly into `/backup/`. Combined with `--delete`, a mistaken slash can change the deletion scope substantially. Check both paths before running the command.

## Preview before writing

```sh
rsync -anv project/ host:/backup/project/
```

`-n` performs a trial without changing files; `-v` lists the planned activity. Use this before `--delete`, before the first synchronization, or whenever you are unsure how rsync interprets the paths.

By default, rsync does not remove extra files at the destination. Adding `--delete` makes the destination match the source file set by removing files that exist only at the destination:

```sh
rsync -anv --delete project/ host:/backup/project/
```

Remove `-n` only after the preview shows exactly the intended changes. The destination must be the correct directory; `--delete` is not a harmless cleanup option.

`--delete` considers only directories within the synchronized scope. An ordinary exclude rule both hides a file from the sender's list and protects its counterpart at the destination from deletion. `--delete-excluded` changes that protection boundary: a file excluded from the sender may then be removed at the destination. If the sender encounters an I/O error, rsync normally disables deletions to avoid turning a temporary read failure into mass removal. A dry run should therefore check paths, filters, and the deletion list.

## Filters and destination safeguards

```sh
rsync -a --exclude='.git/' project/ host:/backup/project/
rsync -a --backup --suffix='.old' project/ host:/backup/project/
```

`--exclude` takes a pattern matched relative to the transferred tree; multiple rules can be stored in a file and supplied with `--exclude-from=file`. The first matching rule decides inclusion or exclusion, so put required includes before broad excludes; a later include cannot undo an already matched exclude. Parent directories must also remain traversable so rsync can discover children ([rsync manual](https://download.samba.org/pub/rsync/rsync.1#FILTER_RULES)). Use `-n` to confirm that required files are not accidentally filtered out.

By default, rsync commonly compares size and modification time to decide whether a file needs transferring. `--checksum` reads file contents to decide whether they differ, at additional I/O and CPU cost; it does not replace the checksum used to verify a file transferred in a run. `--ignore-existing` skips files already at the destination; `--backup` saves an existing version before overwriting it; `--update` avoids overwriting a destination file with a newer timestamp. These options express different policies; none replaces checking your backups.

`--update` depends on timestamps, so clock skew or unreliable timestamps can produce surprising results. `--partial` keeps an interrupted file so a later run can continue more quickly; consider `--partial-dir` if you do not want an incomplete file to appear under its final name. Use these options only after deciding on the update policy; they do not replace content checks or recovery planning.

## How destination files are replaced

Normally rsync writes the new contents to a temporary file and moves it into the destination name after the transfer completes. This avoids exposing a partly written file under its final name, but applies to each file separately; the directory tree is not replaced as one atomic transaction. `--delay-updates` holds temporary files until near the end of the run and then renames them in quick succession. It needs extra disk space and still does not provide an atomic snapshot of the entire tree.

`--inplace` writes directly into the destination file. Its contents can be left inconsistent if the process is interrupted, and hard links to the file see the changing data too. Use it only when those effects are acceptable and there is a concrete reason, such as limiting temporary space in a particular workflow.

## Speed and limits

`-z` compresses data in transit. It can help on a slow link with compressible data; on a fast link or with already-compressed data, the benefit may be small. `--stats` summarizes transfer activity. A successful synchronization does not by itself prove that data has been backed up independently: accidental deletion or source corruption can propagate to the destination, especially with `--delete`.

If an upload saturates the link, `--bwlimit` caps rsync's rate and leaves capacity for other connections. Measure before enabling compression: on a fast LAN, CPU time spent compressing and decompressing may slow both ends. Large sequential transfers often suit network storage better than random access across many small files, which is sensitive to latency.

When the same update must be applied to several destination trees that start from the same state, batch mode can record one update with `--write-batch=FILE` and apply it with `--read-batch=FILE` to corresponding destination trees. The destinations need a compatible starting state; a batch is a packaged update, not a general backup format.

When data crosses an untrusted network, protect both endpoint authentication and confidentiality; correct file permissions alone do not prevent eavesdropping. With rsync over SSH, SSH provides an encrypted channel and host authentication, while access to the destination files still needs its own restrictions.

## A safer workflow

1. Confirm the source, host, and destination directory.
2. Decide whether the destination should contain the source directory itself or only its contents; check the trailing slash.
3. Run `rsync -anv ...` and review files that would be added, updated, or deleted.
4. Remove `-n` only after the preview is correct.
5. For important data, keep independent versions or backups; synchronization is not a substitute for backup.

## Check your understanding

**Do `rsync -a dir host:dest` and `rsync -a dir/ host:dest` create the same destination layout?** They differ when `dest` already exists as a directory: the first puts `dir` inside it; the second puts the contents there. If `dest` does not exist, destination naming can make the layouts look alike; inspect the destination conditions with a dry run.

**Does `--delete` remove files from the source?** No. It removes destination paths absent from the source, within the transfer scope.

**Does `-n` really transfer or delete files?** No. It previews the plan; use it to inspect the operation before applying it.

**What does rsync send when the destination file resembles the source?** In delta mode, the sender finds source blocks that match signatures from the destination's basis file, then sends block references and the unmatched bytes. The receiver still reads the basis file and builds the replacement.

**Is a daemon connection such as `host::module` encrypted like SSH?** Not by default. Module authentication is not encryption; use SSH or TLS when the transport needs protection.

## Read next

Compare `rsync` with [NFS and remote-file semantics](/en/notes/network/nfs-remote-file-semantics/) and [SMB/CIFS between Linux and Windows](/en/notes/network/smb-cifs-linux-file-sharing/): rsync transfers copies in individual runs, while NFS/SMB provide network access to file trees with semantics and failures shaped by the connection.

For the delta mechanism, see the [rsync algorithm report](https://rsync.samba.org/tech_report/). For authoritative options, transport modes, and security limits, see [rsync(1)](https://download.samba.org/pub/rsync/rsync.1).
