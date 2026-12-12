---
title: "TCP Listen Backlog, SYN Queue, and Accept Queue"
category: "Network"
tags: ["network", "tcp", "linux", "server"]
description: "Choose a listener address, distinguish socket reuse options, and understand the TCP queues involved in server overload."
updated: 2026-10-29
sources:
  - title: "listen(2) — Linux manual page"
    url: "https://man7.org/linux/man-pages/man2/listen.2.html"
  - title: "Linux IP sysctl documentation"
    url: "https://docs.kernel.org/networking/ip-sysctl.html"
  - title: "bind(2) — Linux manual page"
    url: "https://man7.org/linux/man-pages/man2/bind.2.html"
  - title: "ip(7) — Linux manual page"
    url: "https://man7.org/linux/man-pages/man7/ip.7.html"
  - title: "socket(7) — Linux manual page"
    url: "https://man7.org/linux/man-pages/man7/socket.7.html"
  - title: "ipv6(7) — Linux manual page"
    url: "https://man7.org/linux/man-pages/man7/ipv6.7.html"
  - title: "IPV6_V6ONLY — Linux manual page"
    url: "https://man7.org/linux/man-pages/man2/IPV6_V6ONLY.2const.html"
translationKey: "network/tcp-listen-backlog-accept-queue"
---

A server calls `listen()` to accept TCP connections. Before the application calls `accept()`, the kernel may be holding state for an incomplete handshake or for a completed connection waiting for the application. These two stages are commonly explained as the SYN queue and the accept queue.

## bind chooses the address and port a server accepts on

A new TCP socket has no local address yet. `bind()` assigns a local IP address and port to the socket; `listen()` makes it wait for connections. The bound address determines which packets addressed to local addresses can match the listener. It does not open a firewall, create a route, or make the service reachable from the Internet by itself.

| Listener address | What it means in practice |
| --- | --- |
| `127.0.0.1:8080` | Bound only to the IPv4 loopback address; a client on another machine connecting to the server's LAN address will not match this listener. |
| `192.0.2.20:8080` | Bound to that specific local address; a request to another local address is not automatically accepted by this socket. |
| `0.0.0.0:8080` | Uses the IPv4 wildcard address to accept on local IPv4 addresses; routing and the firewall still determine whether a path reaches the socket. |

On Linux, binding an address that is not local commonly returns `EADDRNOTAVAIL`; binding an address already used by another socket may return `EADDRINUSE` under the current reuse rules. Separate a socket-address binding error from a firewall or routing error: they occur at different steps.

The bound address and a connection's 4-tuple answer different questions. A listener can wait at one local address/port; when a client connects, a child socket represents one specific local/remote pair. Thus many clients can connect to a listener on port 443 without becoming one connection.

`SO_REUSEADDR` and `SO_REUSEPORT` are different. On Linux, `SO_REUSEADDR` relaxes some local-address checks during rebinding, but it does not let two active listeners claim the same endpoint. In particular, if an existing listener is bound to the wildcard `0.0.0.0:8080`, a new socket cannot bind `192.0.2.20:8080` just by setting this option. Linux also requires both the program that bound the port earlier and the program requesting reuse to set `SO_REUSEADDR`; some operating systems have different rules. [Linux `socket(7)`](https://man7.org/linux/man-pages/man7/socket.7.html) documents these binding boundaries.

On Linux, `SO_REUSEPORT` lets a group of sockets bind the same address; for TCP, multiple listeners can receive connections through the same port. Every socket must set the option before binding, and the processes must have the same effective UID. This organizes multiple listeners; it does not mean “ignore every port conflict.” Both options govern binding; neither makes reuse of a connection's 4-tuple during TIME_WAIT safe by itself. Check the exact semantics of the operating system before relying on them.

### How specific are the endpoints TCP matches?

A port alone does not identify one connection. TCP uses the IP address and port at both ends, so several connections can share `192.0.2.20:443` when their peers or source ports differ. The listener stays in `LISTEN`; the kernel creates a child socket with the connection's four-tuple, then `accept()` returns that child's descriptor to the application.

§13.7 describes matching passive endpoints from the most specific to the broadest:

| Local address | Client-side address | Meaning |
| --- | --- | --- |
| `local_IP:local_port` | `client_IP:client_port` | One specific peer. The abstract TCP model can describe this endpoint, but ordinary Berkeley sockets do not let a server create a listener by `bind()`ing to the client's endpoint; the server usually waits and inspects the peer after receiving the connection. |
| `local_IP:local_port` | `*:*` | Any peer connecting to one specific local address and port. |
| `*:local_port` | `*:*` | Any peer connecting to the port on the local addresses covered by the socket; this is the common wildcard form. |

This is a protocol-level way to understand specificity when choosing an endpoint for an incoming connection. It does not promise that every overlapping set of listeners can successfully `bind()` at the same time: conflict rules also depend on the operating system, address family, and socket options. On Linux, `SO_REUSEADDR` does not let a new listener take a port already used by a wildcard listener.

### Does an IPv6 wildcard listener accept IPv4?

An `AF_INET6` socket bound to `::` can also accept IPv4 when `IPV6_V6ONLY` is off; the IPv4 address is then commonly represented as IPv4-mapped IPv6, such as `::ffff:192.0.2.30`. If `IPV6_V6ONLY` is on, the socket accepts only IPv6, so an application may need a separate IPv4 listener. On Linux, the default comes from `/proc/sys/net/ipv6/bindv6only`, which current documentation says is usually `0`; other operating systems may choose a different default.

Thus, a line such as `:::443` in a socket-inspection tool shows an IPv6 wildcard address, but does not by itself prove that the socket accepts IPv4. Check `IPV6_V6ONLY` and the running OS policy before deciding whether one or two listeners are needed. Firewalls and routes are separate layers.

## Backlog

Backlog is a hint or limit related to the number of completed connections waiting for `accept`; the effective limit also depends on kernel settings such as `somaxconn`. The SYN backlog and SYN-cookie mechanism have separate parameters. Names and implementation details vary by kernel.

In the common Berkeley sockets model, the kernel handles the SYN and completes the three-way handshake before the application receives a socket through `accept()`. A listener may therefore have already replied successfully to a client while an established connection is still waiting for the application. Operating systems commonly manage incomplete SYN requests (a SYN/request queue) separately from completed connections waiting for `accept()` (the accept queue), but backlog accounting and limits vary by kernel.

When the accept queue is full, the stack may delay a response, drop SYN/ACK, or behave in another way; the client may retransmit and time out. This does not necessarily mean no process is listening. SYN cookies reduce state allocated for unauthenticated SYNs by encoding enough information in the SYN-ACK to reconstruct state when a valid ACK returns. They do not make `accept()` faster or fix a full accept queue. Some TCP options may not be negotiated when cookies are used, so this is a protective mechanism with trade-offs, not a substitute for capacity planning.

If an application does not call `accept()` quickly enough, the accept queue may fill; clients may retry or time out depending on configuration. If the SYN queue is flooded or receives many incomplete SYNs, the kernel uses protection mechanisms and state timeouts.

## Follow a connection from SYN to accept

Use a two-queue model without SYN cookies or TCP Fast Open. Assume an effective accept-queue limit of two connections; this is illustrative, not a claim that `listen(fd, 2)` has exactly the same boundary behavior in a particular kernel. The listener is `198.51.100.20:443`. Three clients use different endpoints; the listener remains LISTEN while child connections change state.

| Event | SYN/request queue | Accept queue | Connections handed to the application |
| --- | --- | --- | --- |
| C1 sends SYN; server sends SYN-ACK | C1 in SYN_RCVD | Empty | None |
| C2 sends SYN; server sends SYN-ACK | C1, C2 | Empty | None |
| C1's valid final ACK arrives | C2 | C1 is ESTABLISHED | None |
| C2's valid final ACK arrives | Empty | C1, C2 | None |
| Application calls `accept()` and receives C1 | Empty | C2 | C1; listener stays open |
| C3 finishes its handshake in the freed space | Empty | C2, C3 | C1 remains a separate connection |

C1/C2 may successfully return from `connect()` and send requests before the server application first calls accept. The kernel can buffer their data; TCP ACKs do not establish that a handler read the request. When the application stalls between `listen()` and `accept()`, a connection probe may succeed while business requests wait a long time. Connect latency and time to application response measure different things.

`accept()` removes a connection from the pending queue and returns a **new descriptor**; it does not remove port 443 from the listener. A thousand accepted connections can share local port 443 with different remote endpoints. Backlog does not limit the total number of connections the application serves; those connections also depend on memory, descriptors, workers/event loops, and downstream resources.

If C4 arrives while C2/C3 fill the accept queue, there is no universal OS response. A stack may ignore a request and rely on retry, while another policy resets it; behavior also depends on handshake stage and configuration. In some cases a client has received SYN-ACK and considers itself ESTABLISHED while the server cannot complete the child connection. Neither a server-side `ss` snapshot nor a client's “connect succeeded” alone reconstructs both endpoints' state.

On Linux, `listen(backlog)` limits completed connections waiting for `accept()`, then the kernel caps it at `net.core.somaxconn`. Incomplete handshakes use separate limits and protections, including `net.ipv4.tcp_max_syn_backlog` and SYN cookies. Inspect listener queues with `ss -lnt` and compare `sysctl net.core.somaxconn net.ipv4.tcp_max_syn_backlog`; the two queues describe different server conditions.

### How does Linux handle a full accept queue?

Linux has a separate switch, `net.ipv4.tcp_abort_on_overflow`. Its default is `0`: if a short burst fills the queue, a connection may recover after the application accepts connections and frees space. Setting it to `1` makes the kernel reset connections when the listening service is too slow to keep up. This is Linux-specific policy, not a portable meaning of `listen()`.

For example, if an event loop stalls for only a few hundred milliseconds and then resumes, immediately resetting waiting connections can turn a brief slowdown into client-visible failures. The kernel documentation says to enable this only when the daemon cannot be tuned to accept connections faster; it also warns that enabling it can harm clients. It does not increase processing capacity, enlarge the accept queue, or fix a full SYN queue. When the queue grows, first examine how quickly the application calls `accept()`, its workers/event loop, CPU, and downstream services.

The book records a version-specific experiment: on the tested Linux system, the first four connections completed immediately, then later ones completed in pairs about nine seconds apart; Solaris 8 and FreeBSD 4.7 completed the first two, while the third and later attempts timed out. These are results for the operating systems, test program, and configuration in the book—not predictions for Linux or BSD today. The lesson to retain is that a full queue can separate the time a client reports a successful connection from the time the application starts handling it; determine the actual behavior on the stack you run.

## Backlog buys time for a burst

Suppose an average of three connections/s finish handshaking and seek entry to the accept queue while the application accepts only one connection/s under sustained load. Ignore retries and fluctuations for a rough calculation: the queue grows by two connections each second. Four slots fill from empty in about two seconds; eight slots buy about four seconds. The accept rate remains one/s, so increasing backlog extends burst absorption without repairing a sustained capacity deficit.

When the burst ends soon enough and the application continues accepting, backlog helps: waiting connections can be served instead of immediately being rejected or retried. They retain state/buffers and incur queueing latency. If client deadlines are shorter than the expected wait, holding more connections may make users wait longer and still fail. Choose backlog alongside concurrency limits, deadlines, and catch-up capacity rather than treating a larger queue as an end in itself.

## Troubleshooting

`ss -lnt` shows listeners; for a listening socket, its queue columns may show the number of waiting connections and the backlog limit. `ss -s`, TCP counters in `/proc/net/netstat`, application logs, and accept-rate metrics help locate the bottleneck.

Increasing backlog only absorbs a burst for longer; it does not make the application process requests faster. Check worker count, event-loop stalls, CPU, file-descriptor limits, and accept latency.

## Change where the waiting happens

**1. A server has 1000 accepted connections and an empty accept queue, with backlog=128. Has it violated backlog?** No. Connections already held by the application are outside the pending accept queue. They face other resource limits; backlog is not a pool size.

**2. The SYN queue is small but the accept queue stays full during a CPU/event-loop stall. Will enabling SYN cookies fix service rate?** No. Cookies reduce state for incomplete handshakes; they do not speed up accept or handlers. Examine time between accepts and the stall's cause; increasing queue space only helps temporarily.

**3. The client successfully connects before the server calls accept. Can the server reject its IP later by making the earlier connect “never have succeeded”?** No. After receiving the socket, the application can close/reset it or reject the application protocol, but cannot undo an already observed connect result. Filtering before the handshake is a separate mechanism at a different layer.

**4. A server binds `127.0.0.1:8080`, and the firewall allows port 8080. Why can another machine still not connect to the server's LAN address?** The listener is bound only to loopback, so a packet addressed to the LAN address does not match that socket. The firewall rule does not change the socket's bound address; the server must bind the LAN address or a wildcard to receive there, and a valid network path and filtering policy are still needed.

**5. A short burst fills the queue; should you enable `tcp_abort_on_overflow` to make the server recover faster?** Not by default. Enabling it makes Linux reset connections when the listener cannot keep up; it does not make the application accept faster. First find out why accepting is slow, and consider this switch only after understanding its effect on clients.

**6. Two established connections use local port `443`. Can TCP confuse them?** No. TCP distinguishes both endpoint addresses and ports; different remote addresses or ports make different four-tuples. The listener keeps waiting for new connections while each connection has its own socket.

**7. A server has one `AF_INET6` listener on `::`. Can we conclude it accepts IPv4 clients too?** No. It depends on `IPV6_V6ONLY` and the OS default. On Linux, check `bindv6only` or the socket setting; `::` alone does not prove dual-stack behavior.

## Further reading

A server socket needs a backlog coordinated with its worker pool, timeouts, and process resource limits.
