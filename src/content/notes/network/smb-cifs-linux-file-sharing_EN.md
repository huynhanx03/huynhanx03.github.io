---
title: "SMB/CIFS file sharing between Linux and Windows"
category: "Network"
tags: ["network", "smb", "cifs", "file sharing"]
description: "Understand SMB shares, Samba, mount.cifs, identity mapping, and permission boundaries on network files."
updated: 2026-10-29
translationKey: "network/smb-cifs-linux-file-sharing"
---

SMB is a family of file and printer sharing protocols common in Windows environments. Linux can act as an SMB client or server through Samba; Linux tools commonly call the client filesystem CIFS, and `mount.cifs` can negotiate SMB3 today. Samba is software that implements the protocol, not a separate protocol name. A successful mount does not prove that server-side file permissions match the POSIX permissions shown on the client.

## Shares and identity

A server exports a share with share-level permissions or ACLs; files inside it have their own permissions or ACLs. Users may be authenticated through local accounts, a domain, or Kerberos depending on the environment. UID/GID mapping, SIDs, and ACLs affect how Linux displays ownership and modes.

For a small Samba server, share configuration is usually in `smb.conf`; `[global]` contains shared settings, while `[share-name]` defines the path and policy for an individual share. `browseable = no` hides a share from browse lists but does not replace access control. `valid users`, interface and firewall restrictions, and Linux file permissions determine who can actually access it. Do not enable guest access for a writable share without a clear reason and tight limits.

Here is a read-only share for a group named `team`:

```ini
[team-docs]
    path = /srv/samba/team-docs
    read only = yes
    valid users = @team
```

To allow writes, change the share policy and grant the necessary permissions on the Linux directory; both layers must allow the operation. `read only = no` alone cannot override operating-system file permissions. `[global]` holds server-wide settings; `[homes]` can create a share for the authenticated user's home directory, while `[printers]` configures printer services. After editing, run `testparm -s` to check syntax and effective configuration; service and log names vary by distribution.

A Samba account and a Unix account are related but are not automatically the same password store. With a local passdb, a user commonly needs a valid Unix account and then must be added to Samba's database with the appropriate administration tool. Password synchronization between the two systems is a separate policy; enabling it without understanding the consequences can unexpectedly lock users out.

In an organization, a domain controller or Kerberos may manage identities instead of a local password database on each machine. Either way, an authenticated account must still be allowed into the share; access is then limited by the permissions of the Unix account that `smbd` uses to access the path. A share appearing in a browse list does not mean that everyone can open it.

At the command line, `smbclient -L server` lists shares the account is allowed to see; `smbclient //server/share` supports interactive file transfer. Mounting through CIFS is convenient for applications that expect ordinary paths, but credentials should be supplied through a protected file, keyring, or suitable authentication mechanism—not placed directly in the command line.

## Client mounts

The `mount.cifs` target uses the form `//server/share`, which differs from NFS mount syntax:

```sh
sudo mount -t cifs //fileserver/team-docs /mnt/team-docs -o credentials=/etc/samba/credentials/team-docs,ro
```

A credentials file can contain `username=`, `password=`, and, depending on the environment, `domain=`; restrict its read permissions (for example, `chmod 600`) and do not put passwords in commands, shell history, logs, or shared configuration. Use a keyring or Kerberos when supported. `smbclient -L //fileserver -U user` lists shares visible to the account; `smbclient //fileserver/team-docs -U user` checks access without mounting. Set `vers=` only to address a specific negotiation issue; do not lower the protocol without understanding the risk. Do not broadly enable SMB1 just to connect one old device.

SMB can sign or encrypt a session according to the capabilities and policies of both endpoints. Signing helps detect modification; encryption protects contents from being read in transit. Neither replaces server authentication, account controls, or network restrictions. Do not expose SMB ports directly to the Internet; restrict clients with a firewall or VPN and keep the service updated.

## How an SMB file operation travels

In a common SMB2/SMB3 connection over TCP port 445, the client and server first negotiate a shared dialect and capabilities with `NEGOTIATE`. `SESSION_SETUP` then authenticates a principal and establishes a session; only after that does `TREE_CONNECT` attach the client to a specific share. Opening a file uses `CREATE`; reads and writes use `READ` and `WRITE`; byte-range locks may use `LOCK`; and the client closes the open with `CLOSE`. Each step can fail at a different permission boundary: successful authentication does not guarantee share access, and share access does not guarantee that a file can be opened.

If an application needs to request that the server push cached file data to its persistent store, the client can send `FLUSH` (on Linux this is commonly requested through `fsync()`). The `nostrictsync` mount option deliberately skips asking the server to flush on `fsync()`, so check the actual mount configuration. A successful response says the server completed the flush request according to its contract; the final guarantee still depends on whether the server filesystem, controller, and storage honor that request. A normal `WRITE` response should not be treated as proof that the data has reached durable media.

SMB2/SMB3 signing protects message integrity; it does not hide the contents. Protocol-level SMB encryption is available from SMB 3.0 onward and protects data in transit. Dialect 3.1.1 also provides pre-authentication integrity, binding negotiation and session-setup messages before authentication is complete. The usable features depend on the dialect supported by both endpoints and their policies; inspect what was negotiated instead of inferring it from a successful mount ([Microsoft: SMB features](https://learn.microsoft.com/en-us/windows-server/storage/file-server/smb-feature-descriptions), [SMB signing](https://learn.microsoft.com/en-us/windows-server/storage/file-server/smb-signing-overview)).

## Failure semantics

A network partition can stall a file operation or return an error. Caches, oplocks, and leases improve performance but do not provide the same consistency as a local disk. If the client sends a write and loses its connection before receiving the response, it may not know whether the server completed the write. Retrying a non-idempotent operation without checking state can make the application behave incorrectly. Applications should not assume locks, caches, or renames over SMB behave exactly like those on a local filesystem.

A lease or oplock is a conditional promise that lets a client cache some combination of read data, write data, or handles while the server has not observed a conflicting operation. For example, client A has a write-caching lease; when client B opens the file in a conflicting way, the server sends a break. If A is losing write-caching rights, it must flush dirty data and byte-range locks to the server; if it is losing read-caching rights, it must discard that cached data; then it acknowledges the new state. This mechanism reduces round trips while telling clients when to narrow their caches. It does not turn multiple application operations into one atomic transaction.

In the Linux CIFS client, `cache=strict` follows SMB2/CIFS semantics closely and is recommended when multiple clients access the same files. `cache=loose` can be faster but relaxes consistency; the kernel documentation warns it can cause data corruption with concurrent readers and writers. The option name and defaults depend on the kernel version; check the local `mount.cifs(8)` manual ([Linux `mount.cifs(8)`](https://man7.org/linux/man-pages/man8/mount.cifs.8.html#CACHE_COHERENCY), [MS-SMB2: lease break](https://learn.microsoft.com/en-us/openspecs/windows_protocols/ms-smb2/4f35576a-6f3b-40f0-a832-1c30b0afccb3)).

Some servers support durable handles: a client can request that an open file survive a short connection interruption and try to reconnect while the server retains the handle. This does not apply to every open, does not last indefinitely, and does not prove whether a write with a lost response was completed. Persistent handles target continuously available shares where supported; they depend on server and storage/cluster architecture and are not a property of every SMB share ([MS-SMB2: handling connection loss](https://learn.microsoft.com/en-us/openspecs/windows_protocols/ms-smb2/eb5bfe99-47fe-4e87-8e87-08a084dcefb6)).

When a connection fails, check in layers: DNS and the server address; routing and firewall access to SMB; whether Samba or Windows file service is running; whether the account authenticated; whether the share permits it; and the server-side path and file permissions. On Linux, `smbclient -L` checks the shares visible to the client, `testparm -s` validates the server configuration, and `journalctl` or Samba logs help diagnose the service. Commands and unit names vary by distribution.

## Choosing a network file access method

Not every workload suits a remote filesystem. Sequentially reading a large file often benefits from buffering; opening and updating thousands of small files randomly is more affected by latency. Keeping a frequently accessed source tree or interactive data on a local disk may be faster.

SSHFS is a lightweight userspace option for simple Linux sharing when the server already permits SFTP: it uses SSH to mount a remote directory. Encryption and userspace conversion add overhead, and multi-user setups have limits. Cloud storage mounts often use FUSE; this is an intermediate userspace program, not a local filesystem with identical performance or semantics. For each option, consider authentication, encryption, permissions, and behavior when the connection drops.

## Summary

- Share permissions and file ACLs are two separate permission layers.
- `NEGOTIATE`, `SESSION_SETUP`, `TREE_CONNECT`, and file operations are distinct protocol boundaries.
- Samba lets Linux act as an SMB client or server.
- UID/GID mapping affects how ownership appears on the client.
- Signing protects integrity; encryption protects confidentiality; neither grants file access.
- Leases/oplocks coordinate caching; durable handles offer only a bounded reconnect opportunity.
- Network failures and caching make remote-file semantics differ from local files; `FLUSH` is a separate durability request.

## Check your understanding

**Does permission to access a share mean every file in it is readable?** No. File ACLs or permissions can still deny access.

**Does a successful SMB mount prove that writes are durable?** Check the protocol and server/storage contract.

**Is a password safe in a mount command because only an administrator can see it?** It may leak through process listings, shell history, or logs.

**If a client loses its connection just after issuing `WRITE`, is retrying guaranteed not to write twice?** The client cannot conclude that from its side alone. Without a response, the operation's status may be uncertain; inspect application or file state before deciding to retry.

**Can a client keep a lease forever without telling the server?** No. A conflicting operation makes the server request a break; the client must flush any required data and narrow its cache to the new state.

## Read next

Compare NFS and AFS to understand other file-sharing protocols and consistency models.

## References

- [Microsoft [MS-SMB2] overview](https://learn.microsoft.com/en-us/openspecs/windows_protocols/ms-smb2/4287490c-602c-41c0-a23e-140a1f137832): message groups, session lifecycle, shares, and files.
- [Microsoft: SMB features](https://learn.microsoft.com/en-us/windows-server/storage/file-server/smb-feature-descriptions) and [SMB signing](https://learn.microsoft.com/en-us/windows-server/storage/file-server/smb-signing-overview): SMB3 encryption, dialects, and integrity protection.
- [Samba `smb.conf(5)`](https://www.samba.org/samba/docs/current/man-html/smb.conf.5.html): sections, shares, users, guest access, and protocol negotiation.
- [`mount.cifs(8)`](https://man7.org/linux/man-pages/man8/mount.cifs.8.html): `//server/share`, credentials, UID/GID mapping, and CIFS/SMB3 mount behavior.
- [MS-SMB2: lease break](https://learn.microsoft.com/en-us/openspecs/windows_protocols/ms-smb2/4f35576a-6f3b-40f0-a832-1c30b0afccb3), [FLUSH](https://learn.microsoft.com/en-us/openspecs/windows_protocols/ms-smb2/e494678b-b1fc-44a0-b86e-8195acf74ad7), and [connection loss](https://learn.microsoft.com/en-us/openspecs/windows_protocols/ms-smb2/eb5bfe99-47fe-4e87-8e87-08a084dcefb6): cache coherence, flushing, and handle recovery.
