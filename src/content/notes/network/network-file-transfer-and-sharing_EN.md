---
title: "Choosing How to Transfer and Share Files over a Network"
category: "Network"
tags: ["network", "file transfer", "file sharing", "filesystem"]
description: "Distinguish copying files from mounting a remote filesystem, then choose a protocol based on workflow, operating systems, and network trust."
updated: 2026-10-29
translationKey: "network/network-file-transfer-and-sharing"
---

When two machines need to exchange files, first ask: does the receiving machine need **a copy**, or does it need to **access a remote directory as a filesystem mounted on its own machine**? These needs may look similar when opening a file, but they differ in connection behavior, caching, failures, and write permissions.

| Need | Common approach | What to consider |
| --- | --- | --- |
| Send or fetch a few files | SCP or SFTP over SSH | Convenient for direct transfers; the server still controls authorization and authentication. |
| Repeatedly transfer or synchronize a directory tree | `rsync`, often over SSH | Can send only changes; check paths and do a dry run before using deletion options. |
| Share directories between Windows and Linux | SMB through Samba or CIFS | Understand share permissions, Samba accounts, and Linux file permissions separately. |
| Mount a remote Linux directory with little setup | SSHFS through FUSE | Convenient for a small scope; still affected by network latency and user-space overhead. |
| Mount a filesystem from a storage server or NAS on a managed network | NFS | Suits environments with appropriate network and access policies; network failures differ from local-disk failures. |
| Mount a cloud storage service | A FUSE-based filesystem | A directory-like interface does not imply local-filesystem performance, consistency, or durability. |
| Temporarily let another machine download a directory | A short-lived HTTP server | Expose only what is needed; do not leave a temporary service open to an untrusted network. |

`scp` is a command name; it does not always identify the transfer protocol on the wire. Since OpenSSH 9.0, `scp` uses SFTP by default. If compatibility with a server without SFTP or the older protocol's pattern handling is required, `scp -O` forces SCP/rcp; in that mode, remote wildcard expansion goes through the remote shell and quoting rules differ. Do not change quoting based on habit before checking which mode the client and server use.

## A copy is different from a remote filesystem

`rsync`, SCP, and SFTP transfer data between two endpoints. When the command finishes, the receiving machine has a copy it can use independently, subject to the chosen synchronization policy. In contrast, NFS, SMB, and SSHFS access a file tree over an active connection. If the network is slow or disconnected, reads and writes may stall, fail, or leave the application with an uncertain state.

So do not choose NFS merely because you want to “copy something conveniently,” and do not expect an rsync copy to update itself like a mounted directory. If multiple machines edit the same data, define who can write, how conflicts are handled, when changes become visible on other machines, and how to recover from failures.

One quick way to tell the models apart: after disconnecting the network, a downloaded copy may still open; a file being read from a remote mount may not. A mount lets an application use familiar paths on the server, but each operation may involve network round trips and protocol-specific caching.

## A temporary HTTP share

If another machine only needs to download a few files on the same network, Python includes a small HTTP server. Run it from a directory containing only the files you intend to share:

```sh
python3 -m http.server 8000 --bind 192.168.1.20 --directory ./share
```

Replace the address with the LAN address of the sharing machine; the other machine can open `http://192.168.1.20:8000`. Stop the server with `Ctrl+C` as soon as the transfer is done. This server does not provide authentication or HTTPS, so do not use it for sensitive files or on a public network. Restrict both the served directory and bind address to avoid exposing more than intended. Python documents `http.server` as a basic tool, not a production server.

## When you need access to a remote directory

SSHFS mounts a directory that the account can access over SFTP at a mount point owned by the user:

```sh
mkdir -p ~/mnt/shared
sshfs user@server:/srv/shared ~/mnt/shared
fusermount3 -u ~/mnt/shared   # unmount command varies by FUSE version
```

Some systems use `fusermount -u` or `umount`. SSHFS carries filesystem operations over SFTP and FUSE; the server must permit SSH/SFTP, and the mount point must belong to the user running the command. It is a convenient mount for one user, but latency, disconnections, and userspace overhead still apply. It does not by itself solve concurrent multi-writer synchronization or large-scale shared-storage design.

NFS is commonly used with Linux/Unix and NAS devices on a managed network; SMB/Samba is often a better fit when Windows clients need access. Both turn network requests into operations that look like local file APIs, but the network does not become a local disk: the same `open()` or `write()` can involve timeouts, caching, authentication, and permissions. NFSv3 has auxiliary RPC services; NFSv4 consolidates more functionality around port 2049. SMB is organized around shares, identities, and ACLs; Samba lets Unix systems act as SMB servers or clients.

## Permissions and trust boundaries

A secure transfer protocol does not decide by itself who may modify files at the destination. SSH protects SCP/SFTP or rsync-over-SSH, but the remote account still needs least-privilege permissions. With SMB, a successful mount does not prove that client identity and POSIX permissions match the server's policy. With NFS, client restrictions, exports, and firewalls must fit the network where it is used.

Before sharing, restrict the permitted addresses or interfaces and users; avoid guest access or broad write permissions without a specific reason. For synchronization that can delete data, preview the changes and keep an independent backup.

Answer three questions separately: **who can connect**, **who may read or write a share**, and **who may act on each file on the server's operating system**. Encryption protects data in transit; it does not replace authentication or authorization. NFS with `sec=sys` mainly relies on client-supplied UID/GID values, which are not cryptographically authenticated identities just because the network is trusted. On an untrusted network, place file-sharing protocols behind a VPN or configure an appropriate security mechanism instead of exposing their ports directly to the Internet.

## Performance depends on the access pattern

Sequentially reading one large file can benefit from buffering and requires relatively few round trips. Randomly opening, statting, renaming, or updating thousands of small files is more sensitive to latency because each operation may require another exchange with the server. For this reason, source trees and datasets under frequent active editing often belong on local storage; use network storage for copies, centralized storage, or sequential reads when appropriate. Actual performance also depends on caches, protocol, client count, server, and network, so measure with the real workload.

Cloud storage can be presented as a directory through a FUSE filesystem. Trace an application calling `stat()` on `/mnt/cloud/report.csv`:

| Step | What happens |
| --- | --- |
| 1 | The application calls a filesystem syscall such as `stat`, `open`, or `read`. |
| 2 | The VFS passes the request to the kernel's FUSE component, which sends it over the FUSE connection to a userspace filesystem daemon. The kernel waits for the daemon's reply. |
| 3 | The daemon maps the operation to its backend protocol, such as SFTP or a cloud object-storage API; it may need to authenticate and send a network request. |
| 4 | The daemon returns data or a success/error status to the kernel, and only then does the application's syscall finish. |

This is a model of the boundary, not a promise that every syscall always creates exactly one packet or network request: the daemon and backend may cache or combine operations. But a cache miss across thousands of small metadata operations can require many userspace and network waits, unlike sequentially reading one large file. If the daemon stops or the backend stops responding, a pending operation may fail or hang until a timeout or recovery mechanism handles it; the exact behavior depends on the filesystem and client. FUSE uses a kernel module to connect the VFS to the daemon process, while that process supplies filesystem contents and metadata. This lets developers implement adapters and protocol handling in userspace, but adds a process dependency and a network path. A directory-like interface does not guarantee that rename, locking, caching, latency, or durability match ext4 or XFS. The [kernel's FUSE documentation](https://docs.kernel.org/filesystems/fuse/fuse.html) describes this kernel–daemon boundary.

That is also why no single remote-sharing design fits every environment. Each system chooses trade-offs among file semantics, caching and consistency, authentication, behavior during network failures, performance, and operating cost. A kernel client can integrate closely with filesystem interfaces, but implementing and maintaining complex protocol and authentication behavior is harder. A FUSE adapter moves more work into userspace, which is more flexible but adds a request handoff and a dependency on the daemon. AFS is one example for a large organization: callbacks tell clients when cached data must be invalidated, while Kerberos supplies shared identity; both require supporting infrastructure and administration. For a small network, SMB/NFS or an rsync copy may be easier to operate. See [AFS and callback caching](/en/notes/network/afs-callback-cache/) for more detail on keeping client caches aligned with server changes.

## A quick selection guide

- For a one-time transfer, use SCP or SFTP.
- For repeated transfer of a directory tree, consider rsync.
- For several machines working on the same file tree, consider SMB or NFS based on operating systems and access policy.
- For a lightweight mount for one user or machine, SSHFS may be enough, but it does not replace a large-scale shared-storage design.
- For remote storage across locations or many users, treat identity, synchronization, conflicts, durability, and recovery as a separate architecture problem; a single mount protocol does not solve all of it.

## Check your understanding

**Does the `scp` command prove that the connection uses the old SCP/rcp protocol?** No. OpenSSH 9.0 and later use SFTP by default; `-O` forces SCP/rcp. The command name alone does not tell you how wildcards or paths are handled.

## Further reading

- [rsync: transfer files and synchronize directories safely](/en/notes/network/rsync-file-transfer-and-safe-sync/)
- [SMB/CIFS between Linux and Windows](/en/notes/network/smb-cifs-linux-file-sharing/)
- [NFS: remote filesystems and cache consistency](/en/notes/network/nfs-remote-file-semantics/)
- [NFS: RPC, mounts, and differences between v3 and v4](/en/notes/network/nfs-rpc-mount-and-v4/)

### References

- [Python `http.server`](https://docs.python.org/3/library/http.server.html): running a basic HTTP server and its security limits.
- [rsync(1)](https://download.samba.org/pub/rsync/rsync.1): local and remote syntax, quick checks, and synchronization options.
- [SSHFS](https://github.com/libfuse/sshfs): mounting over SFTP and mount-point requirements.
- OpenSSH: [9.0 release notes](https://www.openssh.com/txt/release-9.0) and [`scp(1)`](https://man.openbsd.org/scp): the default protocol change and the `-O` option.
- [`mount.cifs(8)`](https://man7.org/linux/man-pages/man8/mount.cifs.8.html), [`nfs(5)`](https://man7.org/linux/man-pages/man5/nfs.5.html): mount interfaces and client options.
