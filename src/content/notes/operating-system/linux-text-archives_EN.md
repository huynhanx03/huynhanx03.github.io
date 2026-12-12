---
title: "Reading Logs and Packaging Files: grep, tail, tar, and Compression"
category: "Operating System"
tags: ["linux", "text tools", "archives", "compression"]
description: "Combine command-line tools to filter logs and follow files, and understand how archives differ from compression."
updated: 2026-10-28
translationKey: "operating-system/linux-text-archives"
---

Unix provides small programs that process text streams. Connecting them with pipes is convenient for a small task, but pay attention to encoding, quoting, and error status. The same stream model helps explain archives: one tool packages paths, and another compresses the bytes it produces.

## Filter and follow logs

`grep -n` finds matching lines and shows their numbers; `tail -f` follows an expanding file; `less` lets you scroll; `sort | uniq -c` groups identical lines after sorting. If a log is rotated by renaming, `tail -f` may continue following the old file descriptor; `tail -F` usually follows the filename and reopens it after changes.

Basic `grep` regular expressions differ from PCRE; quote special characters to avoid shell expansion and preserve the intended pattern.

## An archive is not the same as compression

`tar` combines multiple paths, metadata, and contents into an archive; gzip, xz, and zstd compress a stream. `.tar.gz` usually means tar followed by gzip, not one tar format that is “compressed internally” at the same layer. Compression and encryption also differ: compression changes the data representation; encryption requires a key to read it again.

```sh
tar -cf backup.tar directory/          # pack, no compression
tar -czf backup.tar.gz directory/     # pack, then gzip
tar -tzf backup.tar.gz                # list entries before extracting
mkdir -p /tmp/restore-check
tar -xzf backup.tar.gz -C /tmp/restore-check
```

Common `tar` flags are `c` to create, `x` to extract, `t` to list, `f` to name the following archive file, `v` to print more names, and `z` to handle gzip. Since `f` takes the next argument, read the full command to avoid writing the archive to the wrong path. `tar` does not remove the archive after extraction.

Before extracting an untrusted source, list entries, inspect their names/paths, estimate the required space, and use a separate staging directory. Unusual paths, symlinks in an archive, duplicate names, or very large files can overwrite unexpected files or fill a filesystem. A listing does not prove trustworthiness, and a checksum only authenticates origin if it came through a trusted channel.

`gzip file` commonly replaces the original with `file.gz`; `gunzip file.gz` decompresses it. Use `gzip -dc file.gz` or `zcat file.gz` to send decompressed bytes to stdout while retaining the source. GNU `tar` has the `-z` shortcut for gzip; `-J` handles xz on implementations that support it. Conceptually, reading a compressed tar archive first removes the compression layer and then reads the tar structure, even when `tar -xzf` combines both operations.

`zip`/`unzip` use the ZIP format for interchange with many systems; `bzip2`/`bunzip2` and `xz`/`unxz` are other compression tools. Choose based on compatibility, speed, compression ratio, and available software; an extension indicates a convention but does not replace format inspection.

## Size and integrity

Compression reduces size when data has redundant structure; already compressed or encrypted data often shrinks little. Reading `.tar.gz` requires decompression and unpacking; reading a standalone `.gz` creates a stream/file output. A hash or checksum can detect changes but does not prove origin if the hash came from the same unauthenticated source.

## Summary

- `grep`, `tail`, `less`, `sort`, and `uniq` can be combined to analyze logs.
- `tail -F` is useful when a log file is rotated or renamed.
- `tar` archives multiple files; gzip, xz, and zstd compress data.
- Inspect an archive before extracting untrusted data.
- Checksums detect changes; authenticity requires a trusted source.
- An archive contains paths and metadata; staging limits the impact of extraction.

## Check your understanding

**Can `.gz` independently store a directory tree and permissions?** Gzip compresses a stream; tar commonly stores the file tree and metadata.

**Does a correct hash prove a file came from a trusted author?** Only if the hash itself came through an authenticated channel.

**Does `tail -f` always follow the new file after rotation?** Not necessarily; behavior depends on the option and rotation method.

**Does `tar -tzf` prove an archive is safe to extract?** No. It helps inspect entries and read the stream, but does not authenticate the source, remove every path/link risk, or guarantee enough free space.

**Why does `gzip file` not create an archive of a whole directory?** Gzip compresses one stream/file; `tar` packages multiple paths and metadata into an archive tree.

## Further reading

The Linux tools topic continues with building, linking, and package installation.

## Sources

- Brian Ward, *How Linux Works*, 3rd ed., Chapter 2, pp. 39–42: gzip, tar create/extract/list modes, compressed streams, and other compression tools.
- [GNU tar manual](https://www.gnu.org/software/tar/manual/) and [GNU gzip manual](https://www.gnu.org/software/gzip/manual/).
