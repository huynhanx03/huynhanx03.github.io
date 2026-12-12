---
title: "Attacks on TCP connections: SYN floods, spoofing, and defenses"
category: "Network"
tags: ["network", "tcp", "security", "protocol"]
description: "Understand how SYN floods, zero windows, and forged packets consume resources or disrupt TCP, and what each layer of defense can and cannot do."
updated: 2026-10-29
sources:
  - title: "Transmission Control Protocol (RFC 9293)"
    url: "https://www.rfc-editor.org/rfc/rfc9293.html"
  - title: "TCP SYN Flooding Attacks and Common Mitigations (RFC 4987)"
    url: "https://www.rfc-editor.org/rfc/rfc4987.html"
  - title: "Improving TCP's Robustness to Blind In-Window Attacks (RFC 5961)"
    url: "https://www.rfc-editor.org/rfc/rfc5961.html"
  - title: "ICMP Attacks against TCP (RFC 5927)"
    url: "https://www.rfc-editor.org/rfc/rfc5927.html"
  - title: "Packetization Layer Path MTU Discovery (RFC 4821)"
    url: "https://www.rfc-editor.org/rfc/rfc4821.html"
  - title: "The TCP Authentication Option (RFC 5925)"
    url: "https://www.rfc-editor.org/rfc/rfc5925.html"
  - title: "TCP User Timeout Option (RFC 5482)"
    url: "https://www.rfc-editor.org/rfc/rfc5482.html"
  - title: "Linux TCP socket options (tcp(7))"
    url: "https://man7.org/linux/man-pages/man7/tcp.7.html"
  - title: "Linux IP sysctl documentation"
    url: "https://docs.kernel.org/networking/ip-sysctl.html"
translationKey: "network/tcp-connection-attacks-and-defenses"
---

TCP must keep state for every connection: both endpoints' addresses and ports, sequence numbers, windows, timers, and the current state. That state lets TCP transfer bytes reliably and recover from loss; it also consumes memory and forces TCP to decide which packets really belong to a connection. The attacks in this note target those two properties.

Assume an attacker can send packets remotely and may be able to spoof source addresses on some networks. The attacker does not necessarily see traffic in both directions. This is different from an attacker who controls an endpoint or can observe the entire path.

## SYN flood: keep the server waiting

When a server receives a SYN for a listening port, TCP begins the handshake and temporarily reserves resources for the incomplete connection. If the server sends a SYN-ACK but does not receive a valid final ACK from the client, the state may remain in SYN-RECEIVED until a timer expires.

Imagine a server with a limit on the number of handshakes it can keep pending. An attacker sends SYNs continuously, often with spoofed source addresses or from many machines, but does not finish the handshake. Resources and queue slots are consumed; new legitimate clients may have to wait or be rejected. This denial-of-service attack targets connection establishment; it does not necessarily interrupt connections that are already established.

Different defenses reduce the state held before the handshake completes:

| Mechanism | How it reduces pressure | Tradeoff |
| --- | --- | --- |
| SYN cache | Stores only a small amount of state at first; creates a full TCP control block after a successful handshake | Still holds some state and memory for pending SYNs |
| SYN cookies | Encodes enough information in the SYN-ACK sequence number to reconstruct state; allocates full state only when a valid ACK returns | The small encoding space may constrain some options; encoding and support vary by implementation |
| Firewall/proxy | Completes or screens handshakes on an intermediate device before the destination server | Moves load and state to another device; adds configuration, latency, or a new bottleneck |

A SYN cookie creates a value tied to the connection and a time period, then encodes enough state in the SYN-ACK sequence number for the server to reconstruct it when a valid ACK returns. Because the handshake has limited space for stored information, some negotiated TCP options may not be retained when cookies are used. On Linux, `tcp_syncookies` is a fallback when the SYN backlog is full; the kernel documentation warns against using it in place of addressing overload from legitimate traffic. The exact implementation depends on the TCP stack.

The book illustrates the cost of compressing state with a Linux encoding described in that edition. Of the SYN-ACK's 32-bit sequence number, the upper 5 bits carry a coarse time counter, the next 3 encode one of eight MSS choices, and the remaining 24 carry a cryptographic hash of the four-tuple and time. When the final ACK returns, the server can check the cookie from its acknowledgment number and reconstruct state instead of retrieving a SYN record kept in memory. This bit allocation shows the limit: the server retains only a small set of MSS values, and negotiated information cannot be arbitrarily rich. The book also warns that this time encoding can fail when a handshake takes longer than 64 seconds; that is a limit of the edition's implementation example, not a general TCP timeout. This is the book's historical design, not a formula shared by every TCP stack or a claim about current Linux source.

Increasing the backlog can absorb a short burst, but it only increases the amount that can wait; it does not remove the source of forged SYNs or solve a sustained flood by itself. Investigation should check arriving SYNs, outgoing SYN-ACKs, returning ACKs, which queue is full, and CPU/network load. The [TCP server and backlog note](/en/notes/network/tcp-server-sockets-backlog/) explains two queues that are often confused.

## A zero window can retain resources after connection setup

An established connection can stop transferring data when the receiver keeps advertising `win=0`. The sender retains connection state and queued data; zero-window probes let it discover when the window reopens. [RFC 9293 §3.8.6.1](https://www.rfc-editor.org/rfc/rfc9293.html#section-3.8.6.1) permits a receiver to keep the window closed for a long time while it continues to answer probes, subject to TCP resource-management limits. A very slow reader, or a peer that refuses to read, can therefore retain memory and connection slots after the handshake completes. This pressures established connections, unlike a SYN flood that occupies SYN-RECEIVED state.

A service can apply backpressure, cap queued data, and set request deadlines. On Linux, `TCP_USER_TIMEOUT` limits how long transmitted data can remain unacknowledged or data blocked by a zero window can remain queued before TCP closes the socket. It does not open the peer's window, change retransmission or persist-probe scheduling, or tell the application whether the server committed a request. RFC 5482 also defines the UTO option to inform the peer of a timeout to consider; it is wire advice, not a guarantee that the peer adopts the same value.

## Spoofed RST: terminate an active connection

TCP identifies a connection by its four-tuple: the IP address and port at each endpoint. A TCP segment carries a sequence number; a receiver accepts data only when it fits the range allowed by its current state and window. If an attacker guesses the connection and a valid sequence number, a forged RST can make an endpoint abort the connection.

Under [RFC 5961](https://www.rfc-editor.org/rfc/rfc5961.html), in synchronized states, an RST whose sequence number exactly equals <code>RCV.NXT</code> can reset the connection; if it is inside the window but does not match exactly, TCP sends a challenge ACK and drops the segment. An RST outside the window is dropped. Exact handling depends on state and TCP implementation requirements.

A challenge ACK is not cryptography. It forces the attacker to guess more precisely and lets the legitimate peer signal its current state. An attacker who can observe traffic or control an endpoint is a different threat model.

## Sequence injection and hijacking

If the endpoints become desynchronized—for example, one believes a byte range was received while the other does not—data that is valid at the TCP layer may no longer match the application's understanding. An attacker may try to inject data by spoofing the four-tuple and guessing a sequence number inside the window. This is a form of sequence-number attack; knowing a service port is not enough, but a large sequence space is not a substitute for cryptographic authentication.

The TCP chapter gives two routes to desynchronization: provoking an invalid state transition during the handshake, as in the related TIME-WAIT assassination scenario, or injecting extra data while the connection is ESTABLISHED. In either case, the problem is that the endpoints no longer agree on which bytes have been sent and received. This note focuses on the model and TCP's limits; the state machine and sequence-number details are covered in the [connection state-machine note](/en/notes/network/tcp-connection-state-machine/).

TCP chooses harder-to-predict Initial Sequence Numbers to reduce the chance that an attacker can guess one connection from an ISN observed in another. Randomized source ports and packet filtering also reduce some spoofing opportunities. The book also lists checking expected Timestamp values as a state check when that option was negotiated. A timestamp can help recognize some old segments, but it is not a MAC and does not prove who sent a packet. These measures raise the cost of attack but do not encrypt data or prove a peer's identity; see the [TCP timestamps note](/en/notes/network/tcp-options-mss-window-scaling/) for the distinction between freshness and authentication.

## Forged ICMP can distort PMTU or close a connection

IPv4 Fragmentation Needed and IPv6 Packet Too Big help a sender learn that a packet does not fit the path. If a TCP stack trusts a forged message claiming an extremely small MTU, it can keep sending data but must divide it into more segments. Another ICMP error can make TCP believe a connection or host has failed.

### Follow a forged Packet Too Big message

Assume an IPv4 path has been working with a PMTU of 1500 bytes: one 1500-byte packet has been acknowledged, and another packet of the same size is still awaiting an ACK. With no IP or TCP options, the IPv4 and TCP headers are 20 bytes each, so one segment can carry 1500 − 20 − 20 = 1460 data bytes. An off-path attacker might forge ICMP Fragmentation Needed, quote the right connection and the sequence number of the packet still in flight, and claim an MTU of only 68 bytes.

If the stack immediately trusts that value, the maximum payload under the same assumptions becomes 68 − 20 − 20 = 28 bytes. The same 1460 data bytes now require `ceil(1460 / 28) = 53` segments. Packet, header, and processing counts rise; throughput can fall sharply. This is a packet-size calculation, not a promise of exactly a 53-fold throughput reduction: TCP options, loss, ACKs, window limits, and path characteristics all affect the result.

### Validate before lowering the PMTU

An ICMP error usually contains part of the header of the packet that triggered it. TCP can check that the quoted addresses and ports match the socket's four-tuple, and that the reported sequence number lies in the sent-but-not-yet-acknowledged range: `SND.UNA ≤ SEG.SEQ < SND.NXT`. This rejects many stale or unrelated messages, but it is not cryptographic authentication; an attacker who guesses the connection and sequence number can still pass it.

[RFC 5927 §7](https://www.rfc-editor.org/rfc/rfc5927.html#section-7) describes a more cautious approach after PMTU has already been discovered: if the claimed MTU is smaller than the largest packet the peer has acknowledged, TCP records a pending error instead of lowering the PMTU immediately. If data continues to be acknowledged, the pending message is discarded; if the relevant segment times out, the resulting loss is evidence for applying a lower MTU. RFC 5927 is an Informational document describing a countermeasure; implementation details vary. Waiting can make a stack slower to react to a genuine PMTU change.

Section 13.8 of the book lists three more ways to resist an attack that forces the MTU to an extremely small value: disable PMTUD for the host; ignore an IPv4 Packet Too Big message that advertises an MTU below 576 bytes; or, in the Linux behavior described by that edition, enforce a minimum size for large TCP packets and leave IPv4 DF clear on packets above that size so routers may fragment them. These are implementation choices discussed at the time of publication, not current Linux configuration advice. Disabling PMTUD or allowing fragmentation trades one failure mode for other costs; check the documentation for the target OS and version.

PLPMTUD adds another check by actively probing with progressively larger packets. A successful probe shows that a packet of that size got through; a single failed probe may suggest an MTU limit, while multiple losses or a timeout make the result inconclusive and still require congestion handling. This reduces reliance on ICMP but does not turn every oversized-packet loss into an MTU failure. Current Linux provides disabled, black-hole-triggered, and always-on modes through `tcp_mtu_probing`; consult the documentation for the target kernel before changing it. The [PMTU note](/en/notes/network/path-mtu-discovery-black-hole/) explains probes and black holes in more detail.

For ICMP errors that could close a connection, the TCP stack must also compare the message with the connection's packets and state. An error that does not match current traffic should not automatically abort the connection. Still, blocking all ICMP is not a safe fix: valid Fragmentation Needed and Packet Too Big messages are needed by PMTUD.

## Put each defense at the right layer

| Goal | Suitable defense | What it does not do |
| --- | --- | --- |
| Reduce resources for incomplete handshakes | SYN cache, SYN cookies, proxy, or flood-control policy | Does not solve application capacity after the handshake |
| Make forged TCP packets harder | Hard-to-predict ISNs, sequence validation, challenge ACKs, state-based timestamp checks, packet filtering | Does not provide strong cryptographic authentication on every network |
| Authenticate TCP segments with a shared key | TCP-AO | Does not encrypt payloads or distribute keys itself |
| Protect application content | TLS | Does not prevent every forged RST from closing a TCP connection |
| Protect IP-layer packets/control | IPsec under a suitable configuration | Requires policy and key management at the relevant endpoints |

TCP-AO authenticates segments using configured keys; IPsec can protect at the IP layer. TLS protects application content between TLS endpoints, but TCP still handles RST, sequence numbers, and state underneath TLS. Therefore, “using HTTPS” does not mean every TCP control packet is authenticated by TLS.

## Check your understanding

**Does sending a SYN-ACK mean the server has handed the connection to the application?** Not yet. The server normally moves the connection to the established state only after a valid final ACK; a SYN flood targets requests still waiting for that ACK.

**Does increasing the backlog stop a sustained SYN flood?** Not by itself. It creates more room to wait, but the SYN source may still exceed the server's processing capacity and keep the queue full.

**A peer keeps `win=0` and continues ACKing probes. Will keepalive make the request progress?** No. Keepalive checks whether the TCP peer responds; it does not open the receive window. A `TCP_USER_TIMEOUT` limit can end a connection that waits too long, but the application still needs to handle an unknown business outcome.

**Does TLS make a forged RST unable to close a TCP connection?** No. TLS can detect modified application data, but an RST affects TCP state underneath TLS.

**A 1500-byte IPv4 packet has been acknowledged; the next 1500-byte packet is still in flight when an ICMP message quotes it and claims an MTU of 68. Why might a cautious stack avoid lowering the PMTU immediately?** The recently acknowledged large packet shows that the path carried a packet of that size. A stack can record the PTB and wait for further loss evidence, then discard the message if data keeps progressing. This reduces the risk of being forced down to a false MTU but reacts more slowly if the path really changed.

**The book lists three responses to a forged ICMP message claiming an extremely small MTU. Why is none a good choice for every system?** Disabling PMTUD gives up its protection against fragmentation; ignoring MTUs below 576 blocks only one range of values; allowing routers to fragment trades a small forged packet for fragmentation and processing costs. These are implementation choices from the book's edition, not universal configuration advice.

## Read next

See [TCP state, resets, and TIME_WAIT](/en/notes/network/tcp-state-edge-cases/), [TCP servers and backlog](/en/notes/network/tcp-server-sockets-backlog/), and [TCP-AO in the options note](/en/notes/network/tcp-options-mss-window-scaling/).
