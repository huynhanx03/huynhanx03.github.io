---
title: "NFS: RPC, Mounts, and Differences Between v3 and v4"
category: "Network"
tags: ["network", "nfs", "linux"]
description: "Trace a file operation through NFS, RPC, service discovery, namespaces, session state, and security."
updated: 2026-10-29
translationKey: "network/nfs-rpc-mount-and-v4"
---

NFS lets a program use a familiar filesystem interface to work with a file on another machine. But a read now passes through the NFS client, the network, and the server; latency, lost connectivity, caches, and server state can make the result differ from a local disk.

This note follows one operation from the application to the server, then explains why NFSv3 and NFSv4 use different network mechanisms. OSTEP's NFSv2 request model, cache consistency, durable writes, and uncertain outcomes after a timeout are covered in more depth in [NFS and Remote-File Semantics](/en/notes/network/nfs-remote-file-semantics/).

## Follow one operation from the application to the server

Suppose a program reads **/mnt/shared/report.txt**.

1. The program calls **open** or **read**. The kernel checks its mount table and sees that **/mnt/shared** is an NFS mount point.
2. The VFS routes the operation to the in-kernel NFS client. The file descriptor returned to the program is still local; it is not a socket or a “file descriptor on the server.”
3. The NFS client turns the path into protocol operations. Depending on the version, it uses a known file handle and may send **LOOKUP**, **GETATTR**, **OPEN**, or **READ**.
4. The operations are wrapped in RPC, encoded using XDR, and sent over a negotiated transport—usually TCP in current Linux configurations.
5. The server checks the export, security flavor, identity, and permissions for each operation, then passes the request to its local filesystem.
6. The response returns to the client. The kernel may serve data from cache or send another request; the application sees only the result of its filesystem call.

This path helps divide failures by boundary. If the mount was never established, check service discovery and the export. If the mount exists but **open** is denied, check the namespace, security flavor, and permissions. If an operation stalls, inspect requests and replies, timeouts, the network path, and retry policy.

## RPC is the envelope for a remote call

ONC RPC describes how a client calls a procedure on a server. The message header identifies a call or reply, a transaction ID used to match a reply with its request, the RPC program, version, procedure, and authentication information. NFS payloads are described with XDR; XDR defines how numbers, strings, arrays, and structures are represented so machines with different architectures can decode them.

RPC does not turn the network into a local function call. TCP provides an ordered byte stream and does not preserve application message boundaries. When RPC runs over TCP, record marking delimits RPC records; one record can contain multiple fragments. There is no one-to-one mapping between an RPC and a TCP segment, or between one **read** and one packet.

A timeout also does not prove that the server never performed the operation. A request may reach the server and complete while its reply is lost. The client must then wait, retry, or report an error. The RPC transaction ID helps identify a request and reply; handling duplicate requests and execution guarantees depend on the higher-level protocol and its session state. An application should not assume every network operation can be retried unconditionally.

In our example, if the NFS client sends **READ** and loses the reply, sending again represents the same intent to read data but costs another network round trip. For an operation that changes a file, the client must also distinguish “the server did nothing” from “the server did the work but the reply was lost.” The companion note on [remote-file semantics](/en/notes/network/nfs-remote-file-semantics/) follows retries, caches, and durable writes in more depth.

## NFSv3: file handles and services that may use separate ports

NFSv3 is commonly deployed over ONC RPC. A file handle is an opaque identifier issued by the server so a client can refer to a filesystem object; the client should not decode it as the server's internal path.

When mounting an export, a v3 client commonly uses the **MOUNT protocol** to obtain its initial file handle. The client then calls NFS procedures such as **LOOKUP**, **READ**, **WRITE**, or **GETATTR**. Because a path contains multiple components, the client may look them up one at a time, starting from the previous directory's file handle. NFSv3 returns attributes with many operation results to reduce separate attribute queries.

The client needs to discover where an RPC service is listening. **rpcbind** commonly listens on port 111 and maps a program, version, and transport to a service address. The NFS service commonly uses port 2049, but the mount daemon, lock manager, or status service may use other ports; some deployments allocate auxiliary ports dynamically. Verify the actual ports on the server instead of inferring them from an example configuration.

NFSv3 is designed so that the server need not keep per-client OPEN/CLOSE protocol state as NFSv4 does. That makes server restart recovery simpler, but it does not mean “the server has no state”: files and metadata remain on storage; locking can rely on the Network Lock Manager and a separate status mechanism; and a server may keep caches or nonessential state. The **UNSTABLE**, **DATA_SYNC**, **FILE_SYNC**, and **COMMIT** write semantics belong to durability; see [NFS and Remote-File Semantics](/en/notes/network/nfs-remote-file-semantics/).

### Trace NFSv3 service discovery

A mount may involve several steps, depending on the client and server configuration:

1. The client asks rpcbind for the transport address of the required RPC program.
2. The client contacts the mount daemon to request the export and receive its root file handle.
3. The client calls the NFS service with that file handle to resolve names and operate on files.
4. If the application needs file locking, the client and server may also need separate lock or status services.

So “the server answers ping” or “port 2049 is open” does not prove that the full mount path works. If a firewall blocks port 111 or a dynamically allocated auxiliary port, discovery or mounting can fail even though the server address is reachable.

## NFSv4: namespaces and COMPOUND

NFSv4 brings mounting, locking, and security negotiation into the NFS protocol. The client does not use a separate MOUNT protocol to obtain its initial file handle. Instead, the server presents exports through a shared **pseudo-filesystem**; the client starts at that namespace's root and traverses directories with **LOOKUP**. Thus **server:/shared** names a path in the namespace presented by the server; it need not match a server-internal absolute path such as **/srv/exports/shared**.

NFSv4 has two main RPC procedures: **NULL** to test the service and **COMPOUND** to send a sequence of operations. A conceptual request can set the current file handle to the server root, look up **shared**, look up **report.txt**, fetch attributes, and then read the contents. Combining operations can reduce round trips compared with separate RPCs, but the server processes them in order and returns the result through the first operation that fails; later operations should not be treated as executed.

NFSv4 commonly uses TCP port 2049, so a basic firewall setup is often simpler than for NFSv3. Still, “NFSv4 needs only one open port in every configuration” is too broad: minor version, callbacks, security, transport, and implementation all matter.

### Why do v4.0 and v4.1 differ for firewalls?

NFSv4.0 uses callbacks from the server to the client for some features, such as recalling a delegation. When such a feature is used, the server needs a route back to the client; NAT, firewalls, or multiple interfaces can make the callback address difficult to determine.

NFSv4.1 establishes a backchannel over a connection created by the client to the server. The server sends callbacks over that established bidirectional path, so it does not need to open a new callback connection from server to client in the way v4.0 can require. This removes one firewall complication; it does not remove requirements for state, security, or a working callback path.

## NFSv4 state and recovery after restart

Unlike NFSv3, NFSv4 maintains protocol state for clients, opens, and locks. The server issues a **stateid** so the client can associate operations with the relevant state; a lease lets the server know that a client remains active. Subsequent operations renew the lease as specified by the protocol.

A simplified example:

| Time | What the client and server do | Why the step exists |
| --- | --- | --- |
| A new client connects | The client establishes its protocol identity; in v4.1 it creates a session | The server creates context to recognize the client and manage requests |
| A file is opened | The client sends **OPEN**; the server returns a stateid and open state | Later operations can refer to the open state |
| The file is read or written | The client sends an operation with the appropriate file handle and stateid | The server checks the file and its state |
| Connectivity is lost beyond the lease | The server may expire the client's state | Old state cannot automatically be assumed valid |
| The server restarts | The client may need to reclaim lock/open state during a grace period | The server reconstructs the state that is eligible for recovery |
| The server is still in its grace period | Some new requests, including READ/WRITE requests that may conflict, can receive NFS4ERR_GRACE | The client waits and retries while the server prioritizes reclaim by previous lock holders |

This is an explanatory model, not a promise that every operating system logs the same labels or follows identical visible steps. A server restart, a client restart, and a network partition are different events; recovery details depend on the minor version and implementation. During the grace period, the server must prevent a new lock from conflicting with a lock that an old client may still reclaim. An application may therefore temporarily receive NFS4ERR_GRACE while reading, writing, or requesting a lock; the client should retry with a delay instead of creating a tight retry loop. The server may process some operations earlier if it can prove they cannot conflict.

NFSv4.1 adds a **session** with slots and sequence numbers to detect repeated requests on a channel. The RFC requires exactly-once processing for COMPOUND/CB_COMPOUND requests that begin with **SEQUENCE/CB_SEQUENCE** on that session channel. Do not extend that to “every file operation or application workflow runs exactly once”: sequence/replay guarantees have a defined request and session scope, and applications still need to understand timeouts and operation semantics.

## Identity, permissions, and transport protection

Export policy decides which clients may reach a filesystem tree. Permissions on each object and identity mapping then determine whether an operation is allowed. The name **alice** on two machines does not guarantee that both accounts have the same UID.

For example, this exports a read-only directory to one subnet while retaining the default root mapping:

~~~text
/srv/shared 192.168.1.0/24(ro,sync,root_squash,sec=sys)
~~~

**root_squash** commonly maps requests with UID/GID 0 to an anonymous account; it does not replace network restrictions or checks for other sensitive UIDs. **sec=sys** relies on the UID/GID sent by the client and does not provide cryptographic proof that the user really owns that UID.

Kerberos flavors provide different levels of protection: **krb5** authenticates the user; **krb5i** adds integrity checking; **krb5p** adds privacy protection for RPC data. Kerberos must be configured on both sides. RPC-with-TLS is transport protection supported by Linux NFS when the kernel, **nfs-utils**, and **tlshd** are suitable; it does not replace authorization, export policy, or user authentication.

## Diagnose one boundary at a time

| Symptom | Check first | Question to answer |
| --- | --- | --- |
| Service discovery fails during a v3 mount | **rpcinfo -p SERVER**, rpcbind, mountd, and firewall rules | Can the client find the correct program, version, transport, and port? |
| The server is reachable but the export will not mount | Export table, export name, MOUNT response; for v4, check the pseudo-root and namespace path | Is the client asking for a name the server actually presents? |
| The mount succeeds but **open** is denied | **sec=**, UID/GID, root squash, export rule, and file permissions | Which flavor authenticates the request, and which identity does the server map? |
| A command stalls while the server is unavailable | **nfsstat -m**, mount options, routes, packet loss, and kernel logs | Is the client retrying under hard behavior or allowed to return an error under soft behavior? |
| NFSv4.0 delegation/callback fails | Check the callback path and firewall in both directions | Can the server reach the address the client advertised? |

On the client, **findmnt -t nfs**, **nfsstat -m**, and kernel logs help confirm the active version and mount options. On the server, **exportfs -v**, **rpcinfo -p**, and listening sockets help compare the export policy with actual endpoints. Each command is only one piece of evidence: test a real file operation as the same user and through the same path as the application.

## Check your understanding

**Does one RPC request correspond to one TCP segment?** No. RPC is an application-layer message; TCP segments the byte stream independently, while record marking frames RPC records.

**Why can an NFSv3 mount fail even though port 2049 is open?** The client may also need rpcbind, the mount daemon, or auxiliary services; it may also be requesting the wrong export or security flavor.

**Does stateless NFSv3 mean the server stores no data or cannot use locks?** No. “Stateless” refers to per-client protocol state needed to serve file requests; files persist on storage, and locking may use a separate protocol.

**Does an NFSv4.1 backchannel mean the server opens a connection to the client?** Not in the common v4.1 backchannel model: the client establishes the path, and the server sends callbacks over it.

**Does a v4.1 session guarantee that every application workflow runs only once?** No. Sequence/replay guarantees have a defined operation and session scope; applications still need to handle timeouts and operation semantics.

## Continue reading

- [NFS and Remote-File Semantics](/en/notes/network/nfs-remote-file-semantics/): caches, stale handles, retries, hard/soft behavior, and durable writes.
- [Container Mount Namespaces and cgroups](/en/notes/operating-system/container-namespaces-cgroups/): why two processes may see different mount trees.
- [Firewalls, NAT, and Connection Tracking](/en/notes/network/firewalls-nat-conntrack/): inspect the network path and connection state.

## References

- [RFC 5531: ONC RPC](https://www.rfc-editor.org/rfc/rfc5531.html) and [RFC 4506: XDR](https://www.rfc-editor.org/rfc/rfc4506.html): RPC messages, framing, and data representation.
- [RFC 1833: Binding Protocols for ONC RPC](https://www.rfc-editor.org/rfc/rfc1833.html): rpcbind and endpoint mapping.
- [RFC 1813: NFSv3](https://www.rfc-editor.org/rfc/rfc1813.html): file handles, procedures, MOUNT, locking, and stable writes.
- [RFC 8881: NFSv4.1](https://www.rfc-editor.org/rfc/rfc8881.html): COMPOUND, namespaces, sessions, state, and backchannel.
- [RFC 2203: RPCSEC_GSS](https://www.rfc-editor.org/rfc/rfc2203.html) and [RFC 9289: RPC-with-TLS](https://www.rfc-editor.org/rfc/rfc9289.html): RPC security flavors and transport protection.
- [nfs(5)](https://man7.org/linux/man-pages/man5/nfs.5.html), [exports(5)](https://man7.org/linux/man-pages/man5/exports.5.html), and [mountd(8)](https://man7.org/linux/man-pages/man8/mountd.8.html): Linux NFS client/server behavior.
