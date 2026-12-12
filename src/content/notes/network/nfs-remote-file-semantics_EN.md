---
title: "NFS: remote filesystems and cache consistency"
category: "Network"
tags: ["network", "nfs", "distributed filesystem"]
description: "Understand NFS clients and servers, remote procedure calls, file handles, and consistency differences from a local disk."
updated: 2026-10-28
translationKey: "network/nfs-remote-file-semantics"
---

NFS lets a client access server files through an interface similar to a local filesystem. The client kernel turns an operation into a network request; the server checks the handle and permissions, accesses the underlying filesystem, and returns a result. The network adds latency, timeouts, retries, and server failures to the semantics.

## File handles and protocol

NFS uses opaque file handles to identify exported objects; the client does not necessarily send an absolute pathname for every operation. Mount negotiation determines the export, protocol version, and options. NFSv3 relies heavily on a stateless request model; NFSv4 adds stateful features such as leases, locking, and compound operations.

The classic NFSv2 model illustrates why statelessness can help a server recover quickly: each request carries the file handle, offset, count, and necessary data, so the server does not have to keep a file descriptor or current offset for every client. A handle commonly combines a volume identifier, inode, and generation so an old handle does not accidentally access a newly reallocated inode. The client still keeps a local file descriptor and file offset, then translates POSIX operations into independent requests.

### Statelessness: no per-client open-file state on the server

Imagine a different protocol that sends `OPEN("foo")` to the server and receives descriptor `7`. If the server stores a mapping from `7` to `foo` and its current read position, the next `READ(7)` depends on a table in server memory. A server crash loses that table; after reboot, the server cannot tell which file `7` referred to unless the client and server run an additional recovery step. If the client crashes before sending `CLOSE`, the server must also find a way to reclaim the abandoned descriptor.

NFSv2 keeps the state needed for the next read at the client: the client stores `fd → (file handle, offset)`, and each request carries the handle, offset, and byte count. The server can read from the file and return data without remembering a client's open descriptor:

```text
Before crash: client holds fd 7 → (handle H, offset 4096)
Request:      READ(H, offset=4096, count=4096)
Server crashes and restarts
Next request: READ(H, offset=8192, count=4096)
```

If the client is still alive and retains its local mapping, the next request is self-contained; the server does not need to reconstruct a per-client open-file table. If a client crashes, the server is not left with a remote descriptor that needs closing. This is a benefit of **protocol state**; it does not mean the server has no persistent filesystem state or that the client can ignore lost replies. It also does not protect dirty data that remains only in the client's cache. Retry and durability are separate problems covered below.

## Cache consistency

Clients cache file attributes and data to reduce round trips. Another client may modify a file, so cache visibility is not like an immediately shared RAM variable. Attribute-cache timeouts, close-to-open behavior, protocol version, and configuration affect when an update becomes visible.

In a close-to-open model, a client pushes dirty data to the server when the file is closed; another client that opens it afterward may see the update. To avoid stale cache data, a client checks attributes such as modification time. Attribute caching reduces `GETATTR` round trips but creates a short interval in which stale data may be returned. Therefore, “closed” and “immediately visible to another client” still depend on version, cache timeout, and configuration.

Flush-on-close can also write data unnecessarily. Suppose an application creates a temporary file on an NFS mount, writes an intermediate result, then closes and deletes the file. Under this policy, the contents may cross the network and reach the server before the deletion does, even though no other client ever needed to read the file. Keeping a temporary file in the client cache until it is known to be deleted could avoid those writes, but that is an implementation optimization, not something an application can assume. The consistency policy therefore affects both which version readers observe and how much I/O they pay for.

Applications need coordination if several clients write the same file concurrently. NFS locking and leases do not turn an application into a transactional database.

## Failures and retries

A server restart or network partition can cause a request to time out. The client may retry; idempotent operations are easier to recover. A write may reach the server while its response is lost, leaving the client unsure whether the operation committed. “Hard” and “soft” mount options have different semantics and risks; choose them for the requirement rather than disabling retries just to avoid waiting.

Retrying a WRITE can be safe when it writes the same bytes at the same offset: repeating a “write this value” has the same effect, while repeating a relative operation such as “increment a counter” does not. Creating a directory is a harder case: the first request may succeed while its reply is lost, and a retry may report “already exists,” making the final state difficult for the client to interpret. An NFSv2 server therefore needs a clear durability point before acknowledging WRITE; if it acknowledges data that is only in RAM and then crashes, the client believes the write completed while the server loses the update.

## Security and operations

Export policy, UID/GID mapping, and the RPC authentication flavor all affect who can access a file. They are separate layers: an allowed-client list does not prove each user's identity, and user authentication does not bypass the file permissions enforced by the server.

### Is a UID sent by the client proof of identity?

With `AUTH_SYS`, the client puts a machine name, UID, GID, and supplementary groups into each RPC credential. The server uses those numbers to check file permissions, but the credential has no cryptographic signature proving that the sender is really the user with that UID. The model is trustworthy only when the client and network belong to a trusted administrative domain. A root user on a trusted client can therefore impersonate another UID if the server accepts that client's `AUTH_SYS` requests.

`root_squash` does not turn `AUTH_SYS` into cryptographic authentication. On a Linux NFS server, it maps client UID/GID 0 to an anonymous identity; it does not automatically map other sensitive UIDs or GIDs. `no_root_squash` disables that mapping and can give client root broad authority over files on the server. Evaluate export allowlists, ID mapping, and file permissions separately.

RPCSEC_GSS with Kerberos brings a principal identity into the RPC authentication layer. The protection level depends on the security flavor allowed by the mount and export:

| Flavor | Main protection |
| --- | --- |
| `krb5` | Principal authentication; it does not encrypt file contents in transit. |
| `krb5i` | Authentication plus integrity checks for RPC messages. |
| `krb5p` | Privacy protection for RPC contents, usually through encryption, while retaining authentication and integrity. |

NFSv4.1 requires clients and servers to support RPCSEC_GSS, but support does not mean every mount uses it. Distinguish the RPC authentication flavor actually in use from transport-layer protection; encrypting the transport does not by itself turn an `AUTH_SYS` UID into a Kerberos-authenticated user identity. The server still applies its export policy and file permissions after authentication.

RFC 5531 describes `AUTH_SYS` as client-supplied UID/GID information and warns that this flavor alone does not guarantee security. On Linux, `sys`, `krb5`, `krb5i`, `krb5p`, `root_squash`, and `no_root_squash` each have specific meanings; do not infer the protection level just from a successful mount. Monitor latency, retransmissions, server load, and mount options.

## From a Local File API to an NFS Request

An application still calls `open`, `read`, and `write`, but the NFS client keeps the file descriptor and current offset locally. The server does not need a matching descriptor for every client. When opening `/foo`, the client can send `LOOKUP` with the root directory handle and the name `foo`; the server returns a file handle and attributes. For a read, the client sends the handle, offset, and byte count. Because each request carries enough information to execute it, the server can restart without reconstructing a table of every client's open descriptors.

```text
Application: read(fd, buffer, 4 KiB)
  → client maps fd → file handle + current offset
  → READ(file handle, offset, count)
  → server maps volume/inode → read cache or disk
  → return data
  → client copies bytes to buffer and advances offset
```

A pathname with several components may require several `LOOKUP` requests, one directory at a time. A classic NFSv2 file handle commonly contains a filesystem or volume identifier, an inode number, and a generation number. The generation distinguishes an old inode from a newly reused inode, preventing a long-lived stale handle from accidentally naming a different file.

| NFSv2 procedure | Main request | Successful response |
| --- | --- | --- |
| `GETATTR` | File handle | The file's current attributes |
| `SETATTR` | File handle and attributes to change | The file's attributes after the change |
| `LOOKUP` | Directory handle and entry name | The entry's file handle and attributes |
| `READ` | File handle, offset, and byte count | Attributes after the read and up to the requested bytes |
| `WRITE` | File handle, offset, and data | Attributes after the write; success means the data reached stable storage under the NFSv2 contract |
| `CREATE` | Directory handle, name, and initial attributes | The new file's handle and attributes |
| `REMOVE` | Directory handle and entry name | A success or error status |
| `MKDIR` | Directory handle, name, and initial attributes | The new directory's handle and attributes |
| `RMDIR` | Directory handle and the name of an empty directory | A success or error status |
| `READDIR` | Directory handle, cookie, and byte limit | Entries, a cookie for continuing, and an end-of-directory flag |

These are the ten operations selected in the book's teaching figure, not the complete NFSv2 procedure set. RFC 1094 also defines `READLINK`, `RENAME`, `LINK`, `SYMLINK`, and `STATFS`, along with a few test or later-version procedures. `ROOT` is obsolete: the mount protocol's `MNT` procedure supplies the root file handle. The figure groups requests and responses to teach the basic flow; the table above makes the successful results explicit. For example, `SETATTR` returns the updated attributes, while `READDIR` returns a cookie for the next call, not just file names.

This is the classic NFSv2 model in the book. NFSv3 still aims for a stateless server but adds operations such as `COMMIT`; NFSv4 includes `OPEN`, locks, leases, sessions, and callback/delegation behavior, so it must recover state explicitly. See [RPC, mounts, and NFSv3/v4 differences](/en/notes/network/nfs-rpc-mount-and-v4/) for service discovery, mounts, and firewall configuration.

## Retry Safety Depends on the Operation's Effect

After sending a request, a client may receive no reply because the request was lost, the server was down, or the reply was lost after the server finished. Those cases look alike to the client; a timeout does not reveal whether the operation ran. The NFSv2 model handles many cases with requests that are safe to replay:

| Request | Does repeating it have the same effect? | Why |
| --- | --- | --- |
| `LOOKUP`, `READ` | Usually yes | They only read state |
| `WRITE(handle, offset, bytes)` | Yes if the bytes and offset are unchanged | It overwrites the same range rather than adding another change |
| `MKDIR(name)` | Not completely | The first call may succeed while its reply is lost; a retry may report “already exists” |
| “Increment a counter” | No | Each execution changes the value again |

Idempotent means that one or more executions of the same operation lead to the same final state. It does not mean the request was sent only once, and it does not make every protocol exactly-once. For a non-idempotent operation, the application needs a request ID, deduplication rules, or a way to query whether the result committed.

For example, a client sends `WRITE` and then loses its connection. The server may have completed the write but the reply never arrived; retrying the same bytes at the same offset leaves the file as if it were written once. By contrast, if an RPC charges 100 and the server charged it before the reply was lost, an unrestricted retry may charge twice. This is why retrying a file operation and retrying a side-effecting business operation are different problems.

## Caching Makes Two Clients See Changes at Different Times

Suppose the server initially holds `F[v1]`. Client C1 reads and caches that version. C2 writes `F[v2]` but still has dirty data in its cache. During that interval, C3 may read the older version from the server. When C2 closes the file, the classic close-to-open/flush-on-close model sends the dirty data to the server so a later open has a chance to obtain `F[v2]`.

C1 may still have `F[v1]` cached. The client can use an attribute cache to reduce `GETATTR` calls; while the metadata is still considered valid, it may not know that the server's file changed. When it checks again and sees a newer modification time, it invalidates the old cache and reads again. Keep two questions separate:

- **Update visibility:** when does a client's write reach the server?
- **Cache freshness:** when does another client discover the server changed and discard its stale copy?

In classic NFSv2, close-to-open behavior plus attribute checks is a practical compromise, not instantaneous coherence like shared memory. Actual behavior depends on protocol version, client/server implementation, and cache settings. If several clients write concurrently, close-to-open does not provide a transaction or resolve application conflicts.

## When Does the Server Return Success?

A client may buffer writes before sending them; a server may cache reads. But in the NFSv2 model described by the book, the server returns success for `WRITE` only after the data reaches stable storage. If it acknowledges data that exists only in RAM and then crashes, the client may discard its retry copy while the server's file retains an old block.

```text
WRITE A → server commits durably → return success
WRITE B → server keeps it only in RAM → return success
server crash: B disappears
WRITE C → server commits durably → return success
```

The file may now contain `A + old block + C`, even though the client received success for all three writes. Stable storage may be a disk or protected memory, but calling a device “safe memory” is not enough. RFC 1813 defines it by what it survives: repeated power failures, hardware failures other than failure of the storage device itself, and repeated operating-system crashes and reboots. An ordinary volatile RAM write cache therefore is not stable storage. The RFC allows designs such as battery-backed or UPS-backed caches with recovery software when they meet that contract.

### Why Does NFSv3 Have `WRITE` Followed by `COMMIT`?

NFSv2 requires the server to make each `WRITE` durable before returning success. That tells the client when it can discard the submitted buffer, but waiting for storage after every write can limit throughput. The book describes two server-side approaches: write to battery-backed memory so the server can reply without immediately writing to disk, and use a filesystem designed to write to disk quickly when needed. NFSv3 adds a protocol mechanism for the client and server to coordinate safer asynchronous writes: `WRITE` has a stability level, and `COMMIT` completes the durability step.

| `committed` level returned by the server | What the client can conclude |
| --- | --- |
| `FILE_SYNC` | The data and associated metadata have reached stable storage. |
| `DATA_SYNC` | The data and enough metadata to retrieve it have reached stable storage. |
| `UNSTABLE` | The server may have committed none, some, or all of it; the client must not yet treat the buffer as durable. |

The client may send `WRITE(..., stable=UNSTABLE)`. If the server returns `committed=UNSTABLE`, the client keeps the buffer as “sent but not yet committed,” then later sends `COMMIT` for a range or the whole file. Before returning success for `COMMIT`, the server must flush the relevant data and metadata to stable storage. If all data in the range being committed has already been confirmed at `DATA_SYNC` or `FILE_SYNC`, `COMMIT` may have nothing left to flush.

For example, a client writes blocks A, B, and C to one file. With NFSv2, each write is acknowledged after its corresponding data is durable. With NFSv3, the client may send three writes at `UNSTABLE` and then commit the range once. The server may group work before flushing, but the protocol does not require it to do so. This creates an opportunity to reduce synchronous flush waits; it does not necessarily reduce RPC count, and the benefit depends on the client, server, and storage. A `WRITE` response of `NFS_OK` with `committed=UNSTABLE` does not mean the data is durable.

The response also contains a write verifier. The client compares the verifier from `WRITE` with the one returned by `COMMIT`. If they differ, the server may have restarted between the two operations and lost uncommitted data; the client must resend the uncommitted buffers and commit again. If the verifier is unchanged and `COMMIT` succeeds, the client can release those buffers. This recovers bytes already written to the file; it does not rerun a non-idempotent application operation.

NFSv4.1 also retains `UNSTABLE4`, `DATA_SYNC4`, `FILE_SYNC4`, and `COMMIT`; the fields differ by version. See [RPC, mounts, and NFS versions](/en/notes/network/nfs-rpc-mount-and-v4/) to connect write semantics with service discovery and client/server configuration.

## References for Version Details

- [RFC 1094: NFSv2 specification](https://www.rfc-editor.org/rfc/rfc1094.html) describes the stateless goal and the stable-storage requirement for successful writes.
- [RFC 1813: NFSv3 specification](https://www.rfc-editor.org/rfc/rfc1813.html) describes its stateless-server model and stable-storage operations.
- [RFC 1813 §§3.3.7, 3.3.21, 4.8, and 4.12](https://www.rfc-editor.org/rfc/rfc1813.html) define `WRITE`/`COMMIT`, the write verifier, stable storage, and client buffer states.
- [RFC 8881: NFSv4.1 specification](https://www.rfc-editor.org/rfc/rfc8881.html) describes state, sessions, delegations, callbacks, and the stability levels for `WRITE`/`COMMIT`.
- [RFC 5531: RPC authentication](https://www.rfc-editor.org/rfc/rfc5531.html) defines the `AUTH_SYS` fields and warns that this flavor alone does not guarantee security.
- [Linux `exports(5)`](https://man7.org/linux/man-pages/man5/exports.5.html) documents `sec=sys`, `krb5`/`krb5i`/`krb5p`, `root_squash`, and `no_root_squash`; these details apply to the Linux NFS server.

## Summary

- NFS sends file operations over RPC and the network to a server.
- NFSv3 and NFSv4 differ in state, leases, locking, and protocol features.
- Caching improves performance, but consistency depends on protocol and configuration.
- A timeout creates uncertainty; retries require consideration of idempotency.
- NFSv3/v4.1 may report `UNSTABLE`; the client can release a buffer only after `COMMIT` or a stronger durability confirmation.
- Export and authentication options determine security, not merely whether mounting succeeds.

## Check your understanding

**An application creates a temporary file on NFS, writes it, closes it, and deletes it. Can it assume the data never reached the server?** No. Flush-on-close may send the data before the deletion; retaining it in the client cache until deletion is only a possible optimization.

**Does a successful NFS mount prove that writes are durable?** No. Durability depends on specific synchronization semantics.

**Do two clients writing the same file automatically get transaction isolation?** No.

**Does a timeout prove that a write never reached the server?** No. The server may have processed it while the response was lost.

**If NFSv3 returns `NFS_OK` with `committed=UNSTABLE`, may the client discard the buffer?** No. It must retain the data until `COMMIT` succeeds or a `WRITE` is confirmed at `DATA_SYNC`/`FILE_SYNC`. If the verifier changes, uncommitted data must be resent.

**Does an RPC that reports UID 1001 prove that the caller is Alice on another machine?** No, not with `AUTH_SYS` alone; the server receives a UID asserted by the client. To authenticate a Kerberos principal, the RPC must use the corresponding RPCSEC_GSS flavor and the server must allow it.

## Read next

AFS uses callback caching and a different volume/location architecture to scale an organization-wide namespace.
