---
title: "UDP Servers: Socket Binding, Peers, and Queue Limits"
category: "Network"
tags: ["network", "udp", "socket", "server"]
description: "Follow how local addresses, peers, address families, and receive queues determine which datagrams a UDP server receives and how it replies."
sources:
  - title: "User Datagram Protocol (RFC 768)"
    url: "https://www.rfc-editor.org/rfc/rfc768.html"
  - title: "Requirements for Internet Hosts - Communication Layers (RFC 1122)"
    url: "https://www.rfc-editor.org/rfc/rfc1122.html"
  - title: "udp(7) - Linux manual page"
    url: "https://man7.org/linux/man-pages/man7/udp.7.html"
  - title: "ip(7) - Linux IPv4 API"
    url: "https://man7.org/linux/man-pages/man7/ip.7.html"
  - title: "ipv6(7) - Linux IPv6 API"
    url: "https://man7.org/linux/man-pages/man7/ipv6.7.html"
  - title: "socket(7) - Linux socket API"
    url: "https://man7.org/linux/man-pages/man7/socket.7.html"
updated: 2026-10-28
translationKey: "network/udp-server-socket-behavior"
---

A UDP server does not open a connection for each client like TCP. It creates a socket, binds a local endpoint, and receives datagrams one at a time. Each datagram has source/destination IP addresses in the IP header and source/destination ports in the UDP header; the kernel uses them to find a matching socket and provides peer information to the application.

To understand which request the server handles, track its local address, remote address, and queue state. Looking only at the port is not enough.

## Bind a local address: wildcard or one specific IP?

A socket can bind to a specific local IP and port, or to a wildcard such as `0.0.0.0:9000` or `[::]:9000`. A wildcard usually means the socket can receive datagrams sent to multiple suitable local addresses. Binding to `127.0.0.1:9000` restricts packets to the loopback address, but binding to a specific IP does not by itself mean the application has locked the socket to a particular network device. Device binding is a separate API or option; Linux, for example, has `SO_BINDTODEVICE`.

A host may have many IP addresses because it has multiple interfaces, aliases, IPv4/IPv6, or IPv6 scopes. If a server binds a wildcard, the application may need the **destination IP/interface for each datagram** to apply a policy or choose a response source address. On Linux, ancillary packet information can be read through socket options such as `IP_PKTINFO`; names and equivalent APIs vary among operating systems.

## The kernel chooses a socket by the specificity of its match

A UDP socket can be understood through four fields:

```text
(local IP, local port, remote IP, remote port)
```

A server wildcards the remote address and port to receive from many clients. An endpoint with a specific remote IP/port receives traffic matching that peer. When multiple bindings exist, systems commonly consider a specific binding before a wildcard binding; exact selection and reuse rules depend on the OS and socket options.

For example, within one address family:

| Socket | Local binding | Remote binding | Receive scope |
| --- | --- | --- | --- |
| A | `203.0.113.10:9000` | wildcard | To local IP `203.0.113.10`, from many clients. |
| B | `0.0.0.0:9000` | wildcard | To other local addresses not matched by a specific socket. |
| C | `203.0.113.10:9000` | `198.51.100.8:53000` | Only this specific local/remote pair. |

This is a mental model of matching specificity, not a replacement for the target OS's API documentation. If several processes need the same port, `SO_REUSEADDR` and `SO_REUSEPORT` have their own semantics; do not assume they distribute unicast datagrams the same way on Linux, BSD, and Windows.

## UDP `connect()` sets a peer; it does not handshake

A UDP socket can be `connect()`ed to a peer. The OS stores a default remote address so `send()` does not need a destination each time, selects a suitable route/source address, and commonly filters received packets by that peer. UDP `connect()` sends no SYN, waits for no ACK, and does not prove that a server is running.

A connected UDP socket may also receive ICMP errors related to earlier sends. Timing and how the application sees an error vary among operating systems. On Linux, errors may arrive asynchronously even when the socket is not connected, and an error may belong to a datagram sent earlier. Therefore, `ECONNREFUSED` or `EMSGSIZE` does not always refer to the send call immediately before it. See the target OS's `udp(7)` documentation.

## Multiple servers, broadcast/multicast, and dual stack

Normally, one endpoint owns a local address/port in one address family. Some socket options permit port sharing, but receive behavior depends on the destination type and implementation. With unicast, the kernel commonly selects one socket/process rather than sending a copy to every server. With broadcast or multicast, each socket registered to receive matching traffic may get a copy; this is why some discovery servers need to share a port.

IPv4 and IPv6 may share or separate their port space depending on the OS and `IPV6_V6ONLY`. An IPv6 wildcard socket may accept IPv4 as an IPv4-mapped IPv6 address. If using two separate sockets, explicitly choose IPv6-only or dual-stack behavior to avoid bind conflicts and to avoid exposing a service on an unintended address family.

## A finite queue does not create backpressure

The kernel holds datagrams in a receive queue until the application reads them. Suppose a server can process 800 requests per second but receives 1,000 per second. The queue grows by 200 requests per second; if it has 500 free slots, it fills in about `500 / 200 = 2.5` seconds in this steady-rate model. Real burst sizes, packet sizes, scheduling, and memory limits make this only an illustration.

When the queue fills, the kernel commonly drops datagrams; UDP does not send a flow-control message asking the client to slow down. Routers along the path also have queues; drops there affect every flow using the congested link, not just one socket. A larger socket buffer can absorb a short burst but does not solve sustained overload. The server needs to measure queue/drop behavior, limit pending work, set rate limits, and control worker concurrency. The client protocol needs congestion responses and backoff; aggressive retries make overload worse.

## Treat each datagram as an untrusted request

When a server receives a datagram, it usually needs the source IP/port to reply. If the response must use the same IP address the client targeted, or if policy depends on the destination address/interface, the server needs ancillary metadata in addition to the payload. It should then validate the length and format, authenticate before sending a large response, limit request size/rate, and only then create the response.

UDP has no handshake to validate a source address. A source IP may be spoofed on networks without ingress filtering. A server that sends a large response to a small unauthenticated request can become a DDoS amplifier. A UDP checksum does not verify identity; use a cookie/challenge or protocol authentication before allocating substantial resources or sending many bytes.

If no socket matches the destination port, the host may generate ICMP Port Unreachable. A firewall may filter ICMP and the earlier datagram may simply have been lost; an application should not interpret the absence of ICMP as proof that a server exists.

## Summary

- A UDP server binds a local address and port; a wildcard receives on multiple suitable local addresses.
- The source peer is usually supplied with each datagram; destination IP/interface may require ancillary metadata.
- UDP `connect()` sets a default peer or filters traffic, but does not handshake or prove that a server is alive.
- Socket sharing, specific/wildcard matching, and IPv4/IPv6 dual-stack behavior depend on the OS and options.
- A full receive queue causes drops; UDP itself creates no flow control or backpressure.
- Authenticate before large replies, limit load, and handle congestion to prevent amplification and overload.

## Check your understanding

**A socket bound to `0.0.0.0:9000` receives requests sent to two different local IP addresses. Why might `getsockname()` not be enough to choose the response source IP?** The socket is bound to a wildcard, so its local endpoint may still be `0.0.0.0`. If a reply must use the exact destination address/interface of each request, the server needs packet information from ancillary data.

**If two processes bind the same UDP port with a reuse option, will both always receive a copy of each unicast datagram?** No. For unicast, the kernel commonly selects one endpoint; broadcast/multicast may be copied to multiple matching sockets. Exact distribution depends on the OS and option.

**There are 500 free queue slots, the server handles 800 requests per second, and the client sends 1,000 per second. Why do unlimited retries and timeouts make the queue worse?** The arrival rate already exceeds the service rate by 200 per second; retries add more input and duplicate work instead of reducing the backlog.

## Further reading

See [UDP: Small Datagrams, Simple Semantics](/en/notes/network/udp-datagrams-and-design/) to understand the transport contract used by the socket server.
