---
title: "Internet architecture: datagrams, best effort, and end-to-end"
category: "Network"
tags: ["network", "internet", "architecture"]
description: "Learn the Internet's foundational choices: packet switching, datagrams, best effort, message boundaries, end-to-end, and fate sharing."
updated: 2026-10-29
translationKey: "network/internet-architecture-end-to-end-best-effort"
---

The Internet is a network of networks: it joins unlike technologies and systems so programs can exchange data. Routers forward datagrams using addresses in each packet instead of reserving a separate circuit for every exchange. This design prioritizes interconnection and shared resources; in return, a flow's delay and quality depend on other traffic using the same bottleneck.

## The problem Internet architecture must solve

The Internet is not built as a dedicated transmission path between every pair of machines. Its architecture must connect independent networks, let many activities run at once, and let each network remain separately managed. Other goals include supporting different service types, keeping the effort to attach a new network low, using resources efficiently, and making their use accountable.

“Continue communicating when a network or gateway is lost” is a system-level resilience goal, not a promise that every connection survives every failure unchanged. A router may find another path if one and suitable routing information remain; a TCP connection can still time out, and the application must decide whether to retry or report an error.

## Packet switching and datagrams

In circuit switching, resources or a path are reserved for a connection for some time. Packet switching divides data into packets so traffic can be multiplexed as needed; queues and routers process packets as they arrive. A datagram carries source and destination information in every packet, so the core network need not maintain connection state like a virtual-circuit network.

This is **statistical multiplexing**: each flow uses the capacity it needs when it has data to send. Suppose a link carries 10 Mb/s and two applications each sometimes need 8 Mb/s. When only one sends, it can use nearly the whole link; when both send, their 16 Mb/s demand exceeds the service rate and the queue grows. A fixed 5 Mb/s share for each is more predictable, but wastes 3 Mb/s when one side is idle while the other needs 8 Mb/s. Packet switching uses idle capacity better, at the cost of queues that can increase delay, overflow, and drop packets.

In return, datagrams may be lost, duplicated, reordered, or routed along different paths. IP offers best-effort delivery: routers try to forward packets but do not promise reliable, ordered delivery. TCP or an application can add the semantics it needs at the endpoints.

### How is a datagram network different from a connection-oriented network?

A **virtual-circuit** network may establish a connection before sending data. Each packet carries a short label used by switches to look up per-connection state, and signaling creates and removes state along the path. In a **datagram** network, every packet carries enough source and destination addressing for the network to forward it independently; routers need not store state for each exchange. This reduces dependence on setting up a fixed path and keeps the core simpler, but each datagram carries addressing information and reliability or ordering is usually handled at the endpoints. “Connectionless” IP does not prevent an application from using a transport connection such as TCP.

## Best effort, error detection, and rate control

**Best effort** does not mean the network ignores errors. A link may detect bit errors with a checksum or CRC and discard a damaged frame; some links can also correct some errors. But IP does not promise to retransmit a lost datagram, remove duplicates, or reorder packets. An application that needs reliable delivery can use TCP or implement suitable semantics; lower-layer retransmission may improve performance but does not fully replace end-to-end acknowledgment.

**Error control** handles corrupted or lost data. **Flow control** adjusts the sending rate so the sender does not overwhelm the receiver's ability to consume data. On the Internet, IP usually does not regulate the rate between two applications. TCP implements end-to-end flow control; **congestion control** adjusts the sending rate when the shared path is overloaded. Both can slow the sender, but one protects the peer's receiving capacity while the other protects the network along the path. UDP does not itself provide flow control, reliability, or congestion control; an application using UDP must choose which behavior it needs and how to implement it safely.

For UDP traffic over the Internet, congestion control is not merely an optional convenience. An application or tunnel needs an appropriate response to path conditions so it does not add to congestion or take an unfair share of bandwidth; [RFC 8085](https://www.rfc-editor.org/rfc/rfc8085.html) gives guidance by traffic type.

## When a datagram is lost, which layer knows?

Suppose a program sends three records, `A`, `B`, and `C`, over an overloaded path. A router's full queue drops the packet carrying `B`, while `A` and `C` still arrive. The same packet loss has different effects depending on the transport:

| Behavior | UDP | TCP |
| --- | --- | --- |
| Application sends records | Each send creates a datagram; record boundaries are preserved. | Data enters a byte stream; the application must frame its records. |
| Packet carrying `B` is dropped | UDP does not resend or reorder it. The application may receive `A` and `C`; it needs sequence numbers or record IDs to detect missing `B`. | While the connection remains active, TCP detects the missing byte range and attempts retransmission. Later data may wait behind the gap, so packet loss increases delay. |
| What has been acknowledged? | Receiving one datagram does not prove the others arrived. | A TCP ACK confirms bytes at the peer's TCP layer, not that the destination application processed or persisted an operation. |

If a client sends an update and times out before seeing a reply, two possibilities remain: the server never received the request, or it processed the request and the reply was lost. TCP cannot distinguish them because it provides a byte stream. If retrying could repeat a side effect, the application protocol needs a request ID, an idempotent operation, or a way to check status; using TCP does not imply “exactly once.”

## Message boundaries differ from byte streams

Datagrams generally preserve message boundaries: one application send corresponds to one received unit, within protocol limits. TCP is a byte stream: several writes may be combined, or one write may be split across several reads. If an application needs framing, it must define its own length, delimiter, or record structure.

## End-to-end and fate sharing

The end-to-end argument says that some functions, such as confirming that an application received the correct data, can only be completed fully by the endpoints. The network can still provide error checking or retransmission to improve performance, but that does not replace application-level confirmation when correctness matters.

Fate sharing places state needed for a communication session at its endpoints: if the endpoint survives, a temporary network failure need not destroy all session state. Where to place state is a trade-off among reliability, latency, performance, and manageability.

This principle does not prohibit routers or links from providing error correction, retransmission, or security. Local functions can reduce errors and latency, but only the application has enough context to confirm the meaning of an operation—for example, whether a transaction was actually processed.

## The Internet, private internets, and the Web

In the book's terminology, a lowercase **internet** is a set of networks connected by a common protocol suite; the uppercase **Internet** is the global network using TCP/IP. An **intranet** is a private internet within an organization. An **extranet** exposes some resources to authorized partners. A VPN can provide a tunnel for remote access, but a VPN alone does not decide who may read each resource.

The **World Wide Web** is an application system that runs on the Internet. It includes browsers, servers, HTTP, and identifiers such as URLs. The Web is so visible that people sometimes call it the Internet, but the Internet also carries DNS, email, SSH, data replication, and many other protocols.

## The base architecture does not authenticate or encrypt by itself

An IP source address helps route replies, but a packet does not prove that its sender owns that address. A sender may spoof a source address in some situations, which is one reason to filter source traffic and authenticate at an appropriate protocol. Early Internet protocols also did not encrypt content by default. Wi‑Fi encryption protects an access link; it does not protect data over the entire path. TLS or another end-to-end mechanism is needed when an application requires protection between its endpoints.

DoS exhausts resources such as bandwidth, queues, CPU, or state tables; DDoS coordinates many senders to increase the pressure. This is an architectural and operational limit that requires multiple layers of defense, not just one protocol. The note on [network security foundations](/en/notes/network/network-security-foundations-tls/) goes deeper into authentication, TLS, and protection scope.

## Check your understanding

**Does best effort mean routers do nothing to forward packets?** No. They try to forward them but do not guarantee delivery.

**Does TCP preserve the boundary of each `write`?** No.

**Does end-to-end mean lower layers cannot provide reliability?** No. Lower layers can help performance, but the application must confirm its own required semantics.

**A client sends a request over TCP, times out, and sees no reply. Can it conclude that the server did not process the request?** No. The bytes may have reached the server and the operation may have run before the reply was lost. A TCP ACK only confirms bytes at the peer's TCP layer; the application needs a meaningful response and a safe retry rule.

## Read next

Protocol layers divide responsibilities among link, IP, transport, and application; encapsulation lets each layer handle its part. Continue with [TCP as a byte stream](/en/notes/network/tcp-service-byte-stream/) and [UDP as datagrams](/en/notes/network/udp-datagrams-and-design/) to see how the two transport contracts are implemented.

## Sources

- W. Richard Stevens and Kevin R. Fall, *TCP/IP Illustrated, Volume 1*, 2nd ed., Chapter 1, §§1.1–1.5, pp. 2–22 — packet switching, best effort, flow/congestion control, end-to-end, fate sharing, and transport contracts.
- [RFC 9293](https://www.rfc-editor.org/rfc/rfc9293.html) — TCP's reliable, ordered byte-stream service; ACKs and retransmission belong to the TCP layer.
- [RFC 8085](https://www.rfc-editor.org/rfc/rfc8085.html) — UDP's minimal service and application responsibility for congestion control.
- J. H. Saltzer, D. P. Reed, and D. D. Clark, [“End-to-End Arguments in System Design”](https://web.mit.edu/Saltzer/www/publications/endtoend/endtoend.pdf), 1984 — why some guarantees belong at the application, which knows the full meaning of an operation.
