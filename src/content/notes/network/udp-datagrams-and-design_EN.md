---
title: "UDP: Small Datagrams, Simple Semantics"
category: "Network"
tags: ["network", "udp", "transport"]
description: "Follow the UDP header, message boundaries, delivery failures, and the responsibilities applications take on when using UDP."
sources:
  - title: "User Datagram Protocol (RFC 768)"
    url: "https://www.rfc-editor.org/rfc/rfc768.html"
  - title: "Internet Protocol (RFC 791)"
    url: "https://www.rfc-editor.org/rfc/rfc791.html"
  - title: "Internet Protocol, Version 6 (RFC 8200)"
    url: "https://www.rfc-editor.org/rfc/rfc8200.html"
  - title: "UDP Usage Guidelines (RFC 8085)"
    url: "https://www.rfc-editor.org/rfc/rfc8085.html"
  - title: "QUIC: A UDP-Based Multiplexed and Secure Transport (RFC 9000)"
    url: "https://www.rfc-editor.org/rfc/rfc9000.html"
  - title: "Transport Options for UDP (RFC 9868)"
    url: "https://www.rfc-editor.org/rfc/rfc9868.html"
  - title: "Teredo: Tunneling IPv6 over UDP through NATs (RFC 4380)"
    url: "https://www.rfc-editor.org/rfc/rfc4380.html"
  - title: "Teredo Security Updates (RFC 5991)"
    url: "https://www.rfc-editor.org/rfc/rfc5991.html"
  - title: "IPv4 Address Blocks Reserved for Documentation (RFC 5737)"
    url: "https://www.rfc-editor.org/rfc/rfc5737.html"
  - title: "Teredo Extensions (RFC 6081)"
    url: "https://www.rfc-editor.org/rfc/rfc6081.html"
  - title: "Propagating ECN across IP Tunnel Headers (RFC 9601)"
    url: "https://www.rfc-editor.org/rfc/rfc9601.html"
updated: 2026-10-29
translationKey: "network/udp-datagrams-and-design"
---

An application wants to send a small message and receive one at the other end without opening a TCP connection. UDP supports this with datagrams: each send preserves a message boundary. In return, UDP provides only a minimal service on top of IP. It does not establish a session, retransmit lost data, reorder messages, or adjust its sending rate to congestion.

That does not mean every UDP application must build a complete transport of its own. We need to identify what UDP does, what IP does, and what the application protocol must add.

## One send is one message

TCP gives an application a byte stream. If the sender writes 100 bytes and then another 200, the receiver might read 50 bytes followed by 250; the writes do not create required boundaries in the stream.

UDP preserves boundaries: one send creates one UDP datagram, and one receive takes at most one datagram. If the receive buffer is smaller than the datagram, the API may report or return truncated data; the remainder usually does not become a separate message for the next read. How truncation is exposed depends on the API. This differs from a full kernel receive queue: a full queue commonly drops the whole datagram before the application reads it.

IP can still split a large datagram into IP fragments along the path. UDP sees the complete datagram only after successful IP reassembly. If a fragment is missing, the application usually receives no message; UDP does not request retransmission of just the missing fragment. See [UDP datagram size, fragmentation, and truncation](/en/notes/network/udp-fragmentation-path-mtu/).

## Read the eight-byte header

The UDP header is exactly 8 bytes and contains four 16-bit fields:

| Field | Role |
| --- | --- |
| Source Port | The sender's port; it may be zero when the sender does not need replies. |
| Destination Port | Helps the destination host select a receiving socket or service. |
| Length | The number of bytes in the UDP header and UDP payload; normally at least 8. |
| Checksum | Detects errors in the header, payload, and IP pseudo-header when enabled or required. |

### Follow one datagram through IP

Figure 10-1 in the book places a UDP datagram inside the payload of an IP packet. Each layer has its own header and length calculation. Suppose the application sends 1,200 bytes, with no IPv4 options and no IPv6 extension headers:

| Layer | Calculation | Length |
| --- | --- | ---: |
| UDP | 8-byte UDP header + 1,200-byte payload | UDP Length = 1,208 bytes |
| IPv4 | 20-byte IPv4 header + 1,208-byte UDP datagram | Total Length = 1,228 bytes; Protocol = 17 (UDP) |
| IPv6 | 40-byte IPv6 header + 1,208-byte UDP datagram | Payload Length = 1,208 bytes; total packet = 1,248 bytes; Next Header = 17 (UDP) |

These numbers exclude the Ethernet header and link framing. If IPv6 extension headers are present, they are also part of the IPv6 Payload Length; each `Next Header` points to the following header until the chain reaches UDP, while UDP Length still counts only the UDP header and its payload. Do not add an IPv4/IPv6 header to UDP Length, and do not compare two length fields until you know where each one starts counting.

An empty UDP payload is valid: the length is 8, meaning that only the header is present. UDP and TCP use separate port spaces, although a service often registers the same number for both to make it easier to remember.

UDP Length may seem redundant because IP already knows its packet length, but it marks the boundary of UDP's own data. An IPv6 jumbogram is a special case: when IPv6 uses a Jumbo Payload option for a payload larger than 65,535 bytes, the UDP Length field is zero under the jumbogram rules. Do not interpret that zero as an ordinary zero-length UDP datagram.

The checksum follows different rules for IPv4 and IPv6. Its pseudo-header binds the checksum to the correct pair of IP addresses. The details are in [UDP Checksums, the Pseudo-Header, and IPv6](/en/notes/network/udp-checksum-and-ipv6/).

## Loss, delay, duplication, and reordering

UDP does not promise that a datagram will arrive, arrive in order, or arrive only once. IP may discard a packet because of routing, MTU, congestion, or policy; the receiver's queue may also fill. A delayed datagram does not carry information that lets UDP decide whether it is still useful to the application.

Suppose a client requests an order using request ID `R-42`:

| Time | Event | What the client knows |
| --- | --- | --- |
| 1 | The client sends `create-order, R-42`. | It does not know whether the server received it. |
| 2 | The server stores the order and sends an ACK. | The client has not received the ACK. |
| 3 | The ACK is lost on its way back. | The client cannot tell whether the operation ran. |
| 4 | The client times out and resends `R-42`. | If the server runs it again, it may create a second order. |
| 5 | The server recognizes completed `R-42`, avoids repeating the operation, and returns the saved result. | The client can get its result without duplicating the side effect. |

A request ID helps only if the server retains deduplication state long enough and that state is consistent with the order-creation operation. If the server stores the order but crashes before recording `R-42`, a retry may still create a duplicate. “Retry until an ACK arrives” therefore does not create exactly-once behavior by itself; the application needs idempotency, conditional result storage, or a suitable transaction protocol.

If an application needs ordering, it can number messages and decide how to handle late arrivals. If it needs repair, it can retry or request missing data. Each mechanism adds state, timeouts, and failure cases. If the requirements already resemble a reliable transport, consider TCP, QUIC, or a protocol designed for those semantics.

## Congestion is not flow control

Flow control answers whether a receiver still has buffer space for one sender. Congestion control answers how much the network path can carry without overloading other flows. UDP itself provides neither mechanism.

For example, if a server processes 800 messages per second but a client sends 1,000 per second for a sustained period, about 200 messages per second accumulate in the queue until it fills. Packets are then dropped; UDP does not automatically tell the client to slow down. Unlimited retries can fill the queue faster. Internet applications using UDP need a response to congestion signals, such as reducing their sending rate, limiting retries, and using backoff; [RFC 8085](https://www.rfc-editor.org/rfc/rfc8085.html) provides current usage guidance.

A UDP server may also have no socket bound to the destination port. IP often generates ICMP Port Unreachable, but ICMP may be filtered or never reach the application. A successful send call usually means only that the operating system accepted the data for sending; it does not prove that a server exists or processed the request.

## UDP can serve as the substrate for another transport

QUIC uses UDP to work through widely supported APIs and networks, but builds its own connections, streams, TLS encryption, retransmission, and congestion control above it. Those QUIC properties are not properties that UDP has on its own.

A newer extension is **UDP Options**. [RFC 9868](https://www.rfc-editor.org/rfc/rfc9868.html), published in 2025, defines an option area in the surplus after UDP user data in an IP datagram. [RFC 9869](https://www.rfc-editor.org/rfc/rfc9869.html) uses Request/Response options to specify DPLPMTUD for UDP Options. This capability was standardized recently; an application can use it only when endpoints, APIs, and the path provide the needed support. It does not automatically give every existing UDP socket reliability or congestion control.

## Case study: Teredo carries IPv6 inside UDP

Teredo illustrates how UDP can cross an IPv4 network with NAT: a client wraps an IPv6 datagram inside UDP/IPv4. The client sends an encapsulated Router Solicitation (RS) to a server; the Router Advertisement (RA) returns the Teredo prefix and an **Origin Indication** that reports the public IPv4 address and port observed by the server. With that information, the client tests NAT traversal and builds an IPv6 address. A Teredo server helps bootstrap the client and discover its endpoint; a relay is an IPv6 router that can forward traffic between a Teredo client and the IPv6 Internet.

A Teredo address has a fixed structure: prefix `2001::/32`, the server's IPv4 address, flags, the mapped UDP port, and the mapped IPv4 address. The final port and IPv4 fields are XORed with all-one bits in the address (equivalent to complementing each bit), making NATs less likely to mistake them for embedded ports or addresses that should be rewritten. The address format is partly predictable; [RFC 5991](https://www.rfc-editor.org/rfc/rfc5991.html) updates the flags to make address scanning harder: the old cone bit is deprecated and random bits must be generated randomly. Do not carry the book's old flag interpretation forward as current processing guidance.

### Decoding the mapped port and IPv4 address

Suppose the public endpoint assigned by the NAT is `198.51.100.7:40000`. The `198.51.100.0/24` block is reserved for documentation by [RFC 5737](https://www.rfc-editor.org/rfc/rfc5737.html), so this is not a real public endpoint. XOR each field with a mask of the same width:

| Original field | XOR mask | Value stored in the Teredo address |
| --- | --- | --- |
| Port `40000` = `0x9C40` | `0xFFFF` | `0x63BF` = `25535` |
| IPv4 `198.51.100.7` = `C6 33 64 07` | `FF FF FF FF` | `39 CC 9B F8` = `57.204.155.248` |

To decode the address, XOR each field with the same mask again: `0x63BF XOR 0xFFFF = 0x9C40`, and `39 CC 9B F8 XOR FF FF FF FF = C6 33 64 07`. The original port is `40000`, and the original address is `198.51.100.7`. XOR reverses itself, so the same operation encodes and decodes these fields. This example decodes only the final two fields; the prefix, server address, and flags are separate, and flags must follow the RFC 5991 update.

**Check your understanding:** If the final two address fields contain port `0x63BF` and IPv4 `39 CC 9B F8`, what endpoint did the NAT assign to the client? **Answer:** XOR the port with `0xFFFF` to get `0x9C40` = `40000`; XOR the address with `FF FF FF FF` to get `C6 33 64 07` = `198.51.100.7`.

Once it has an address, a client can try to open a direct UDP path through NATs by sending **bubbles** to create or refresh mappings. On the same link, Teredo clients also use IPv4 multicast `224.0.0.253` to discover one another. If the peer is an ordinary IPv6 Internet host and the client does not yet know a suitable relay, it sends an ICMPv6 Echo Request through the server; the Echo Reply returns through a relay near the destination, after which the client caches that relay address for later traffic. A server mainly helps with control and discovery, while a relay may forward every packet and incur costs proportional to traffic volume.

[RFC 6081](https://www.rfc-editor.org/rfc/rfc6081.html) describes extensions for NAT types that are harder to traverse or to reduce server load: Symmetric NAT Support, UPnP-enabled, Port-Preserving, Sequential Port-Symmetric, Hairpinning, and Server Load Reduction. These extensions exchange TLV trailers; for example, a Nonce supports replay protection in flows that use it, Alternate Address carries another endpoint, an ND Option supports discovery/mapping refresh, and Random Port carries a predicted port. These are optional-extension behaviors; not every Teredo packet has these trailers. The tunnel still needs separate policy and protection because UDP encapsulation does not itself authenticate or encrypt the IPv6 payload. RFC 9601 updates ECN propagation across shimmed tunnels, including Teredo; tunnel endpoints must process congestion markings correctly rather than just remove the wrapper. See [Tunneling and Overlay Networks](/en/notes/network/tunneling-and-overlay-networks/).

## Summary

- UDP preserves datagram boundaries; TCP provides a byte stream.
- The UDP header is 8 bytes; the source port may be zero, and length includes the header and payload.
- UDP does not itself retransmit, reorder, deduplicate, provide flow control, or provide congestion control.
- Retries must handle lost ACKs, duplicate requests, and side effects; a request ID alone is not enough for exactly-once behavior.
- A successful send call does not prove delivery or processing.
- QUIC, UDP Options, and Teredo add behavior in another layer or through a standardized extension; do not attribute that behavior to base UDP.

## Check your understanding

**The client retries request `R-42` because its ACK was lost. Why should the server not simply run the request again?** The operation may have completed before the ACK was lost. The server should recognize the duplicate ID and return the saved result; if recording that result is not atomic with the side effect, a crash can still cause a duplicate.

**Does a successful `send()` mean the server received the message?** No. It does not confirm delivery, a listening destination socket, or application processing; UDP has no built-in ACK.

**Does QUIC being more reliable than UDP mean QUIC protects every UDP datagram?** No. QUIC runs over UDP separately; only datagrams belonging to a QUIC connection are managed by QUIC.

## Read next

See [UDP datagram size, fragmentation, and truncation](/en/notes/network/udp-fragmentation-path-mtu/) to calculate payload sizes, follow fragments, and understand the Path MTU.
