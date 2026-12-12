---
title: "TCP/IP layers and data encapsulation"
category: "Network"
tags: ["network", "tcp/ip", "encapsulation", "protocol"]
description: "Trace bytes from an application through transport, IP, and link layers to understand each layer's responsibility."
updated: 2026-10-29
translationKey: "network/tcpip-layers-and-encapsulation"
---

When a browser sends a request, data does not travel directly from an application function to the network wire. Each layer adds control information so the lower layer knows where to deliver data and how to handle it. At the receiving machine, headers are read in reverse order to deliver the payload to the right application. This is a model of responsibilities: it explains contracts between parts, not a claim that every layer is always a separate module or device.

## Four TCP/IP layers to reason with

| Layer | Main question | Common PDU | Examples |
| --- | --- | --- | --- |
| Application | What does the data mean? | Application-defined message/record | HTTP, DNS, SSH |
| Transport | Which endpoint receives the data, and with what semantics? | TCP segment; UDP datagram | TCP, UDP |
| Internet | Which network address should receive the packet? | IP packet/datagram | IPv4, IPv6; ICMP supports IP |
| Link | How is a frame sent to the next hop on this link? | Frame | Ethernet, Wi-Fi |

The OSI model divides analysis into seven layers. TCP/IP commonly combines some layers; do not force every protocol into one box if it serves multiple roles.

The five-layer model often separates physical from link; the four-layer model combines them as network access/link. When comparing it with OSI, the TCP/IP application layer commonly combines the roles of OSI's application, presentation, and session layers; transport maps to layer 4, Internet/network to layer 3, and link and physical to layers 2 and 1. These are ways to reason, not mandatory physical boundaries in every system. TCP/IP has no standard separate session or presentation layer; applications or their libraries handle sessions, encoding, and data conversion when needed.

### Protocol architecture differs from implementation architecture

**Protocol architecture** defines which messages peers exchange, what fields mean, and what a layer promises to the one above. **Implementation architecture** is how an operating system, driver, firmware, or library turns those rules into running code. Two operating systems can organize their code differently and still communicate if they follow the same on-wire contract.

Layering lets parts evolve without rewriting everything, but boundaries are not sealed. A lower layer can expose an MTU limit upward; packet loss makes TCP retransmit; a firewall may inspect headers; and applications still handle errors and deadlines. During debugging, treat layers as contracts and checkpoints, not walls that prevent every cross-layer effect.

## Encapsulation and decapsulation

An application creates a message; transport adds ports, sequence numbers, and checksums according to its protocol to create a segment or datagram; IP wraps it in a packet with source/destination addresses; the link layer wraps it in a frame for the current link.

```text
Ethernet frame [ IP packet [ TCP segment [ HTTP bytes ] ] ]
```

One `write()` call does not necessarily create one segment or packet. TCP sees a byte stream and may combine several writes or split one write into several pieces. The diagram shows containment only; with HTTPS over TCP, TLS bytes are carried in the TCP stream, while HTTP/3 commonly uses QUIC over UDP and follows a different path.

PDU names vary by document and layer. At a router, the old frame is usually removed to read the IP packet, then a new frame is created for the next link; a router usually does not interpret the TCP/application payload. NAT, firewalls, or proxies may modify or terminate some layers according to their role.

Each layer also **multiplexes** several data types over a shared lower layer, then **demultiplexes** them at the receiver using its identifier: EtherType or a corresponding field distinguishes link payloads, the protocol number distinguishes IP payloads such as TCP/UDP/ICMP, and ports let transport deliver data to the right socket. Each identifier has a different scope; a port does not replace an IP address, and a MAC address does not route across the Internet.

Trace an incoming Ethernet frame in order: link checks the destination address and EtherType; IP checks its destination address and Protocol/Next Header; transport checks ports and endpoint state to select a socket. Tunneling is the case where one IP packet is carried inside another IP packet's payload. Firewalls, NATs, and load balancers may inspect or change additional fields for their job, so “payload stays opaque” is a layering goal, not a promise that every real device never looks inside.

## Addresses have different scopes

An Ethernet MAC address is used on a local link; an IP address identifies an interface in a routed network; a TCP/UDP port identifies a transport endpoint on a host. These address types do not replace one another.

An IP packet carries the final destination address, but a frame targets the next hop on the current link. Across the Internet, a router replaces link headers at each segment; IP addresses commonly remain unchanged except with NAT, tunnels, or other mechanisms.

A host may have several interfaces or addresses; this is **multihoming**, and it does not automatically make the host a router. It acts as a router only when configured to forward packets between interfaces. Likewise, one physical machine can run applications as a host and forward packets as a router.

### Hostnames, IP addresses, and ports answer different questions

A name such as `example.com` is easy to remember; DNS is a distributed application that looks a name up to one or more IP addresses. The name does not replace the IP address during forwarding. IP identifies the destination network/interface; a TCP/UDP port helps select a transport service or endpoint on the host. See [DNS and recursive name resolution](/en/notes/network/dns-recursive-resolution-delegation/) for lookup and caching.

A port is a 16-bit number in the namespace of each transport protocol, not a process ID and not proof of a service's identity. The current IANA ranges are **System 0–1023**, **User/Registered 1024–49151**, and **Dynamic/Private 49152–65535**; dynamic/private ports are commonly chosen by the OS for clients and are not assigned by IANA to services ([RFC 6335](https://www.rfc-editor.org/rfc/rfc6335.html), [IANA registry](https://www.iana.org/assignments/service-names-port-numbers/service-names-port-numbers.xhtml)). Some operating systems restrict binding to System Ports, but that is OS policy, not on-wire meaning.

A server usually keeps a stable service port; a client usually uses a temporary source port. A TCP connection is distinguished by the protocol and the addresses and ports at both ends, not only by its destination port. The kernel can therefore deliver many clients connected to TCP/443 to the correct sockets.

## Hosts, routers, and switches work at different layers

An end host commonly runs applications, transport, IP, and link protocols for its connected networks. A router needs IP forwarding and link protocols for its interfaces; an ordinary Ethernet switch forwards frames on a link and does not need transport or application processing to do so. This is a basic role model: real devices may also run management services, firewalls, NAT, or host functions. IP is multi-hop; a link frame travels one hop to the next hop.

Some supporting protocols are placed between layers for explanation: ARP maps IPv4 to a link address on a multi-access network; ICMP carries IP errors and control information; ICMPv6 also contains Neighbor Discovery and IPv6 address configuration functions. They are often called supporting or adjunct protocols, not ordinary application transport.

## Transport protocols offer different contracts

TCP and UDP are both at transport but provide different contracts. TCP creates a reliable, ordered byte stream and flow control; UDP preserves datagram boundaries but does not itself guarantee delivery or order. An application chooses semantics, not simply “fast or slow.”

TCP and UDP are not the only choices. **SCTP** transfers reliable messages, supports multiple streams, and supports multihoming within one association ([RFC 9260](https://www.rfc-editor.org/rfc/rfc9260.html)). **DCCP** provides an unreliable datagram flow with congestion control, for applications that want to avoid retransmission delay but still need to respond to network load ([RFC 4340](https://www.rfc-editor.org/rfc/rfc4340.html)). They show that reliability, message boundaries, ordering, and congestion control are more independent choices than a single “TCP or UDP” switch.

## Why is layering useful?

An application can use TCP over Ethernet or Wi-Fi without rewriting all its logic. A router can change routes and links without understanding HTTP. Each layer provides its own abstraction and protocol contract.

Layering does not mean the layers are entirely independent. Link MTU affects packets; IP/link latency and loss affect TCP; NAT affects connections; TLS runs above transport but depends on hostname authentication. Debugging must follow several layers.

## How applications organize communication

In the **client/server** model, a client sends requests to a server that offers a service. These are program roles, not machine types: one machine can run both clients and servers. An iterative server is simple but a slow request can block later ones. A concurrent server uses processes, threads, workers, or an event loop to serve more clients, but must manage shared state, bound its queues, and handle overload.

In **peer-to-peer (P2P)** designs, each peer can both request and serve data; the programs form an application-layer overlay. The first challenge is discovery: a new peer needs known bootstrap addresses or another way to find active peers.

### Trace a request through an overlay

Suppose A needs file `F` and has been configured with bootstrap address B:

1. A connects to B to join the overlay. B returns addresses for some active peers and information about the files or services they offer.
2. A asks C for `F`. C does not have the file but can forward the request to D.
3. D can answer. In this example, the response travels back through C to A; another protocol could define a different response path.

```text
Application overlay: A ── ask for F ──> C ── forward ──> D
                     A <──────── data via C <────────── D
Underlying IP:       routes each peer connection through ordinary routers
```

The arrows between peers are logical application relationships, not dedicated wires or routers. IP routers still forward packets according to the IP addresses of the connections carrying each request or response. Bootstrap helps a new peer find a starting point; it does not turn every data exchange into client/server. Conversely, P2P does not guarantee that a system has no coordinating component: some designs still use a bootstrap list or centralized lookup service. Because peers may leave quickly, discovery results can become stale; a protocol needs a way to try another peer or refresh its list, but there is no single algorithm required by every overlay.

Either design usually uses the operating system's socket API to create endpoints, bind/listen/connect, and send or receive data. See [Linux network services and sockets](/en/notes/network/linux-network-services-and-sockets/) for the socket and daemon lifecycle.

## RFCs, standards, and implementations

RFC is a document identifier, not a synonym for “standard.” A document may be Standards Track, Best Current Practice, Informational, Experimental, or Historic. The IETF develops many Internet standards through working groups and review; [BCP 9 / RFC 2026](https://www.rfc-editor.org/rfc/rfc2026.html) and its update, [RFC 6410](https://www.rfc-editor.org/rfc/rfc6410.html), describe the Standards Track. IEEE commonly standardizes links such as Ethernet/Wi-Fi; W3C focuses on many Web technologies; ITU-T handles telecommunications standards.

A standard defines a contract and behavior needed for interoperability; it does not require every OS to use the same code. API differences, defaults, implementation bugs, and performance may still vary. For behavior specific to Linux, Windows, or a library, consult that implementation's documentation.

## How did TCP/IP reach common operating systems?

The book's historical figure shows one reason the Internet grew quickly: an open protocol is useful only when implementations are common enough for real machines to interoperate. In the book's timeline, **4.2BSD in 1983** was the first widely distributed BSD release with TCP/IP. Later 4.3BSD releases improved performance, and Tahoe/Reno brought TCP mechanisms such as fast retransmit, congestion control, and fast recovery into that implementation line. BSD networking source releases in the early 1990s, together with early Linux and Windows TCP/IP stacks, broadened TCP/IP use beyond academic Unix systems.

This is a snapshot ending around 1995, not a list of current operating systems or versions. The point to retain is that a protocol standard, working code, and the way implementations are distributed all affect whether a protocol becomes widely used.

## Summary

- Each layer adds headers for addressing, delivery, or application semantics.
- MAC, IP, and ports have different roles and scopes.
- Routers usually replace frames at each link while forwarding the IP packet.
- Layers allow technologies to be replaced somewhat independently, but do not remove cross-layer dependencies.

## Check your understanding

**Does an Ethernet frame header contain the final destination IP address?** No. The link header addresses the current link; the IP header contains the network destination.

**Does TCP guarantee that an application processes a request exactly once?** TCP provides a reliable byte stream within a connection; exactly-once business behavior requires an application protocol.

**Does a router always preserve every header?** No. Frames change per link, and middleboxes may modify packets or transport.

**Must a request fail immediately if peer C does not have file `F`?** No. If the overlay protocol supports it, C can forward the request to D. IP routers still forward packets for the connections; the application decides whether to forward a request to another peer.

**Does having bootstrap address B make the system client/server?** Not by itself. B may only help a new peer find others; distinguish P2P, client/server, and hybrid designs by asking which component stores data, handles requests, and coordinates peers.

## Read next

To cross a router, a host needs an IP address and must know the network prefix. See IPv4/IPv6 addressing, subnets, and CIDR.
