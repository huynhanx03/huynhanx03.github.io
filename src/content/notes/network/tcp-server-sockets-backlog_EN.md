---
title: "TCP Servers: Sockets, bind, listen, and Backlog"
category: "Network"
tags: ["network", "tcp", "socket", "server"]
description: "Follow a TCP server from socket creation to accepting a client, and understand how a listener differs from a connection."
updated: 2026-10-29
translationKey: "network/tcp-server-sockets-backlog"
---

An open port only tells you that a machine has an endpoint listening for or accepting connections at that moment. To understand what the server actually does, follow the path from the listening socket to the socket for each client.

## From socket to the first client

With Berkeley sockets, a server usually follows four steps:

1. `socket()` creates a TCP endpoint and returns a file descriptor the program can use.
2. `bind()` associates the endpoint with the local IP address and port the server wants to receive connections on.
3. `listen()` marks the socket as a passive listener, ready to receive connection requests.
4. `accept()` takes a waiting connection and returns a new file descriptor for the connected socket.

The socket is a kernel-managed endpoint; the file descriptor is only the process's handle to it. `accept()` does not replace the listener with the new client. The original listener keeps waiting for other clients, while the new socket represents one specific connection.

## Binding limits the destination address

The bound address tells the kernel which destination address can match the listener:

| Listener | Basic scope |
| --- | --- |
| `127.0.0.1:8080` | Accepts connections addressed to the machine's IPv4 loopback only. |
| `192.0.2.20:8080` | Accepts connections addressed to the local address `192.0.2.20`. |
| `0.0.0.0:8080` | IPv4 wildcard, used for the local IPv4 addresses covered by the socket. |

Binding an IP does not open a firewall or create a route; binding one IP also does not mean packets must arrive through one specific network device. Device selection is a separate binding and depends on the operating system. IPv4 and IPv6 also have separate rules for whether one listener can accept both address families.

## Why can many clients share one port?

Once TCP establishes a connection, the kernel identifies it by four values:

```text
local IP address, local port, peer IP address, peer port
```

For example, two clients connect to `192.0.2.20:443`:

```text
192.0.2.20:443 ↔ 198.51.100.8:52000
192.0.2.20:443 ↔ 198.51.100.8:52001
```

The server port is the same, but the source ports differ, so these are two separate connections. The listener remains in `LISTEN`; each established connection has its own socket. Port `443` is therefore not the identity of one connection or proof that the application is healthy.

## `listen()` and `accept()` do not happen at the same time

TCP can complete the three-way handshake before the application calls `accept()`. The client may therefore see `connect()` succeed while the connection is still waiting for the server to handle it. If the client sends data early, the server-side TCP stack may hold that data in a buffer for the application to read later.

Keep two questions separate: “Has TCP established the connection?” and “Has the application received, read, and processed the request?” A successful connection probe does not answer the second question.

`backlog` is related to the number of connections waiting for the application; it is not the number of workers or the total number of clients the server can serve. Incomplete SYNs and completed handshakes are different stages. How the kernel counts limits and handles a full queue depends on the operating system, version, and configuration.

For a two-queue trace, `somaxconn` limits, SYN cookies, the difference between `SO_REUSEADDR` and `SO_REUSEPORT`, and overload diagnosis, read [TCP Listen Backlog, SYN Queue, and Accept Queue](../tcp-listen-backlog-accept-queue/).

## Lifecycle and resources

Errors from `socket()`, `bind()`, `listen()`, and `accept()` can indicate different problems. If setup fails, close file descriptors already created; when a session ends, close its connected socket as well. Timeouts and concurrency limits help prevent slow clients from holding resources indefinitely.

## Summary

- A listener binds a local address/port and waits for new connections.
- `accept()` returns a new socket for one client; the original listener keeps running.
- TCP identifies connections by a four-tuple, so many clients can share a server port.
- A completed handshake does not mean the application has read or processed the request.
- Backlog is one queue limit; overload details depend on the operating system and configuration.

## Check your understanding

**Two clients use the same server address and port, `192.0.2.20:443`. Why does TCP not merge them into one connection?** Their different peer addresses/ports make the four-tuples different.

**Does `accept()` return the listener or a different socket?** It returns a new connected socket for that client; the original listener remains available for other clients.

**Does a successful `connect()` prove that the server processed the request?** No. It reports the connection result from the client's perspective; the server application may not yet have called `accept()` or read the data.

## Further reading

For a deeper explanation of TCP queues and overload behavior, read [TCP Listen Backlog, SYN Queue, and Accept Queue](../tcp-listen-backlog-accept-queue/).

## Sources

- *TCP/IP Illustrated, Volume 1*, 2nd ed., §§13.7.1–13.7.4, pp. 632–640: ports, listeners, bound addresses, client endpoints, queues, and the boundary between the handshake and `accept()`.
- Linux [`ip(7)`](https://man7.org/linux/man-pages/man7/ip.7.html), [`listen(2)`](https://man7.org/linux/man-pages/man2/listen.2.html), and [`accept(2)`](https://man7.org/linux/man-pages/man2/accept.2.html) for Linux API behavior.
