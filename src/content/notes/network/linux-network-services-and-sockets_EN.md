---
title: "Linux network services: sockets, daemons, and systemd"
category: "Network"
tags: ["linux", "network", "socket", "systemd", "service"]
description: "Connect the socket API to daemons, ports, inetd-style activation, service accounts, and firewalls."
updated: 2026-10-28
translationKey: "network/linux-network-services-and-sockets"
---

A network service is a process that receives requests through a socket. A socket is a communication endpoint managed by the kernel; a process operates on it through the file descriptor returned by `socket()`. A socket has an address family, type, and state. A server binds, listens for, and accepts TCP connections, or binds a socket to receive UDP datagrams. The kernel delivers packets to sockets based on addresses, ports, and state.

For TCP, a server keeps a **listening socket** to wait for connections. `accept()` creates a separate socket for each accepted connection; the listening socket remains available for new ones. A simple server can `fork()` a worker for every client, but repeatedly creating processes has a cost. High-load servers often keep workers ready or use an event loop or thread pool. UDP has no TCP connection to `accept()`; the process reads datagrams from its socket and handles each message.

Not every socket uses IP. A **Unix domain socket** connects processes on the same machine using a local address (often a pathname such as `/run/...sock`, and sometimes an unnamed socket), without an interface, route, or network configuration. Linux also supports abstract socket names that do not correspond to filesystem entries. For a pathname socket, owner/mode on the socket and its parent directory help control access; the service should still verify permissions or identity at the right trust boundary because a socket name does not authenticate a request. Unix sockets usually avoid most IP processing and are useful for local IPC, but measure the real workload if performance is the reason for choosing them. D-Bus and some databases use this mechanism; `lsof -U` helps find open Unix sockets. Loopback IP (`127.0.0.1` or `::1`) is still IP networking through the kernel, while a Unix socket is a separate IPC family.

## Daemon lifecycle

A TCP server usually separates its **listener** from its data sockets. The listener calls `socket()`, `bind()`, `listen()`, and then waits in `accept()`; each call to `accept()` returns a new file descriptor for one connection, while the listener remains available for another client. A server may create a worker with `fork()`, keep a pool of processes or threads ready, or use an event loop. This is a choice about how to divide work; the kernel still manages the sockets and moves bytes through their file descriptors.

A UDP server usually binds a datagram socket and reads messages with `recvfrom()` or `recvmsg()`. It has no TCP handshake and does not call `accept()` to create a socket for each peer. One UDP socket can therefore serve many client addresses, but the application must handle lost, duplicated, or reordered messages if its protocol requires that.

An application receives bytes or datagrams and interprets the protocol format itself. For example, an HTTP client distinguishes headers from the body by parsing HTTP structure and its separator. The kernel and TCP do not know “this is a header” or “this is a body”; TCP delivers a byte stream. `curl -v` helps observe the steps of a request; `--trace` can record all sent and received content, so handle it as sensitive data.

A service can run continuously or be socket-activated by systemd: systemd creates the listener first, then starts the service when traffic arrives. With `Accept=no`, the service usually receives a listener and handles multiple connections; with `Accept=yes`, systemd can start an instance per connection if the service is designed for that socket-passing mode. Activation helps some services, but does not automatically make them faster or safer; the socket unit must match how the daemon receives file descriptors.

`systemctl status`, the journal, and the socket list help show whether a service is running, which port it binds, and what it logs. A service may bind to loopback, a wildcard address, or a specific interface; firewall and NAT rules determine whether traffic can reach it.

A port belongs to a transport endpoint, not a “process number.” For the same local address, the kernel demultiplexes traffic using protocol, addresses, ports, and socket state; TCP and UDP can use the same numeric port for different endpoints. A listener on `127.0.0.1` accepts only local IPv4 loopback traffic; wildcard `0.0.0.0` has a broader scope. Bind address, routes, network namespace, firewall, and NAT together determine who can connect.

## Permissions and privilege separation

A service should run as a dedicated user with minimal privileges. If it needs to bind a privileged port or read a protected file, grant a specific capability or permission instead of running the entire daemon as root. Protect secrets, the working directory, and writable paths.

## SSH as a network service

OpenSSH illustrates two roles: `ssh` is a client that opens a connection, while `sshd` is a server that listens (commonly on TCP port 22). A **host key** lets a client recognize the server; the client records trusted keys in `known_hosts`. A **user key** authenticates an account: the client proves possession of a private key, while the server decides which public keys are allowed, commonly through `~/.ssh/authorized_keys`. These key types have different owners and purposes.

If a host key changes, a legitimate cause such as reinstalling a machine is possible, but the warning can also indicate an impostor or a man-in-the-middle attack. Confirm the fingerprint through a console, management channel, or trusted operator before updating `known_hosts`; do not dismiss the warning just to make a connection succeed. A user's private key is never sent to the server; protect it with suitable file permissions, a passphrase, or an agent according to the device's threat model.

The first connection also needs verification: accepting a fingerprint without checking it through a trusted channel does not protect against an attacker intercepting the initial connection. Client configuration usually lives in `/etc/ssh/ssh_config` or `~/.ssh/config`; the server uses `/etc/ssh/sshd_config`. These are separate settings for separate roles.

Server configuration is usually under `/etc/ssh/`; the unit is called `ssh` or `sshd` depending on the distribution. `sshd -t` checks syntax and key files; `sshd -T` prints effective configuration so you can inspect values after defaults and includes. Before reloading or restarting remotely, confirm the port and bind address, keep an active session and a recovery path, then inspect the listener and logs:

```sh
sudo sshd -t
sudo sshd -T
ss -ltnp
sudo journalctl -u ssh -u sshd
```

If `sshd_config` contains a `Match` block, add the connection context to `sshd -T -C user=alice,host=client.example,addr=192.0.2.10` to inspect the effective configuration for that user and host; replace the sample values with the actual user, hostname, and client IP.

`ssh -L` or `ssh -R` can forward another connection through SSH. The tunnel protects the client-to-SSH-server segment; the segment from the SSH endpoint to the destination service still needs protection if it crosses an untrusted network. `scp` and `sftp` transfer files over SSH; `rsync` over SSH suits synchronizing many files while sending only changes.

Limit remote login rights to the account and operational need; usually use named accounts and controlled privilege escalation instead of allowing several people to log in directly as root. Confirm the effective policy and the system's administration process.

## inetd and socket activation

inetd and xinetd are superservers that can hold a listener and start a program when a request arrives. systemd provides a similar mechanism through a socket unit and a file descriptor passed to the service. Not every daemon can accept a passed socket; a mismatch may cause it to open a second listener or fail to receive requests. Check the unit and service documentation before enabling activation.

TCP wrappers (`tcpd`, `/etc/hosts.allow`, and `/etc/hosts.deny`) are an access-control layer tied to how a service is launched. Do not assume those files currently protect a daemon: verify that the service actually integrates the wrapper. Host/network firewalls and the service's own authentication policy still need separate configuration.

## Troubleshoot a listener and request

```sh
ss -ltnp
ss -lunp
lsof -nP -i
curl -v --connect-timeout 5 https://example.com/
```

`ss` shows TCP/UDP listeners and their bind addresses; `lsof` relates sockets to processes when permissions allow. `curl -v` shows client-visible steps such as DNS, TCP, TLS, and HTTP; it does not explain every cause of a failure by itself. Trace output may contain authentication headers, cookies, URLs, or other sensitive data, so filter and redact it before sharing.

## Summary

- A socket connects a process to a TCP or UDP endpoint managed by the kernel.
- A service can listen continuously or be socket-activated.
- TCP listeners, accepted sockets, and UDP datagram sockets have different lifecycles.
- The bind address defines network scope; firewall policy still matters.
- A host key verifies the server; a user public key authenticates a user; `known_hosts` is not `authorized_keys`.
- Run daemons with minimal users and capabilities.
- Inspect the service unit, socket unit, and logs together.
- An SSH tunnel protects only up to its SSH endpoint; assess the next segment separately.

## Check your understanding

**Does a running process mean its port is public on the Internet?** No. Bind address, firewall, routing, and NAT determine reachability.

**Does socket activation make every daemon start faster?** No. The service and workload must support it.

**Is running a daemon as root the simplest safe choice?** No. Reduced privileges limit the impact of a failure.

## Read next

Read [Network Troubleshooting: From Routes to Packet Captures](../network-diagnostics-packet-capture/) to connect a listener to observed packets; see [TCP and the Byte Stream](../tcp-service-byte-stream/) to understand how applications read and write a stream.

## References

- OpenSSH: [`sshd_config(5)`](https://man.openbsd.org/sshd_config), [`sshd(8)`](https://man.openbsd.org/sshd), [`ssh(1)`](https://man.openbsd.org/ssh), and [`ssh-keygen(1)`](https://man.openbsd.org/ssh-keygen)
- systemd: [`systemd.socket`](https://www.freedesktop.org/software/systemd/man/latest/systemd.socket.html)
- Linux man-pages: [`socket(2)`](https://man7.org/linux/man-pages/man2/socket.2.html), [`socket(7)`](https://man7.org/linux/man-pages/man7/socket.7.html), [`unix(7)`](https://man7.org/linux/man-pages/man7/unix.7.html), [`ss(8)`](https://man7.org/linux/man-pages/man8/ss.8.html)
