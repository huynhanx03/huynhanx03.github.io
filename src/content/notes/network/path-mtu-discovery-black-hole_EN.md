---
title: "Path MTU Discovery: large packets across a small path"
category: "Network"
tags: ["network", "ip", "mtu", "tcp", "udp"]
description: "Follow how TCP chooses segment sizes, how ICMP and probes discover PMTU, and how to diagnose a black hole without confusing MSS and MTU."
updated: 2026-10-28
sources:
  - title: "Path MTU Discovery for IPv4 (RFC 1191)"
    url: "https://www.rfc-editor.org/rfc/rfc1191.html"
  - title: "IPv6 Path MTU Discovery (RFC 8201)"
    url: "https://www.rfc-editor.org/rfc/rfc8201.html"
  - title: "Packetization Layer Path MTU Discovery (RFC 4821)"
    url: "https://www.rfc-editor.org/rfc/rfc4821.html"
  - title: "Packetization Layer Path MTU Discovery for Datagram Transports (RFC 8899)"
    url: "https://www.rfc-editor.org/rfc/rfc8899.html"
  - title: "TCP Options and Maximum Segment Size (RFC 6691)"
    url: "https://www.rfc-editor.org/rfc/rfc6691.html"
  - title: "ICMP Attacks against TCP (RFC 5927)"
    url: "https://www.rfc-editor.org/rfc/rfc5927.html"
translationKey: "network/path-mtu-discovery-black-hole"
---

An interface with an MTU of 1500 tells us only how large an IP packet its directly connected link can carry. A packet crosses multiple links, tunnels, and routers; a single smaller segment can limit the entire path. The **Path MTU (PMTU)** is the largest IP packet that the current path can carry without a router having to fragment it.

A router may discard a packet larger than the PMTU. Small packets still get through, so the TCP handshake succeeds; the problem appears only when the application sends a large response, downloads a file, or starts a longer transfer. If the sender never receives the information needed to reduce its size and keeps retrying oversized packets, the connection can appear stuck. This is a **PMTU black hole**.

## Three numbers answer three different questions

- **Interface MTU**: the maximum IP packet size on one specific link.
- **PMTU**: the maximum IP packet size over the current end-to-end path.
- **MSS**: the maximum number of TCP data bytes the receiver permits in one segment.

TCP uses the peer's advertised MSS as a receive limit, but it must still fit packets within the PMTU. A useful per-packet calculation is:

Maximum TCP data = min(peer-advertised MSS, PMTU − actual IP header − actual TCP header)

The actual headers may be larger than their base sizes because of TCP options, IPv4 options, or IPv6 extension headers. MSS excludes these headers.

## Calculate packet size across a PPPoE link

The book uses an Ethernet MTU of 1500 bytes. PPPoE adds a 6-byte header and PPP adds 2 bytes, so the PPPoE link MTU is 1500 − 6 − 2 = 1492 bytes.

With IPv4's 20-byte base header and TCP's 20-byte base header, the maximum TCP payload at an MTU of 1492 is 1492 − 20 − 20 = 1452 bytes. If that segment carries 12 additional bytes of TCP options, its data is limited to 1492 − 20 − 32 = 1440 bytes. The sender subtracts the actual option headers when constructing the packet; this is different from the peer advertising another MSS.

The path may change after a connection opens, and the reverse path may have a different PMTU. The MSS in a SYN therefore is not a final measurement of both directions.

## ICMP-based PMTUD

For IPv4, a TCP sender commonly sends packets with the DF flag set so that routers will not fragment them along the path. If a packet is too large for a link, the router drops it and may send ICMP Destination Unreachable, Fragmentation Needed, with the next-hop MTU. TCP reduces the data size in its segments and retransmits.

In IPv6, an intermediate router does not fragment a packet. If a packet exceeds the PMTU, the router sends ICMPv6 Packet Too Big; the source host must react, usually by reducing the data placed in each packet. IPv6 allows the source to add a Fragment header in some situations, but routers do not fragment packets on the source’s behalf. PMTUD applies to a path, and its result can differ by direction.

The book illustrates this with a link whose MTU is deliberately reduced to 288 bytes. In the capture, the sender first emits a 588-byte IPv4 packet containing 536 data bytes, a 20-byte IPv4 header, and a 32-byte TCP header with options. The router reports an MTU of 288. The next packet carries 236 data bytes: 288 − 20 − 32 = 236. It fits the link without router fragmentation. This is the calculation from a specific experiment; MTU 288 and the sysctl settings in the example are not defaults to copy onto another machine.

## When ICMP does not arrive: a black hole

Classical PMTUD helps TCP reduce packet size only when the relevant ICMP message reaches the sender. A misconfigured firewall or tunnel can block Fragmentation Needed or Packet Too Big. The resulting failure is often hard to recognize:

1. Small SYN and SYN-ACK packets pass, so the TCP handshake succeeds.
2. The sender begins sending segments larger than the PMTU.
3. A router drops a packet and sends ICMP, but the return ICMP message is blocked.
4. The sender does not learn to reduce segment size, retries the oversized packet, and the application waits.

A route change, stale PMTU cache, or asymmetric routing can also make the symptoms vary. An application may work over IPv4 but fail over IPv6 because the stacks use different paths, firewall policies, or ICMP handling.

## PLPMTUD: test packet sizes with packetization-layer feedback

TCP can use PLPMTUD (Packetization Layer Path MTU Discovery) to probe with a larger packet and infer whether it arrived from the progress of the protocol, instead of depending entirely on ICMP. RFC 4821 describes this method for TCP and was updated by RFC 8899. RFC 8899 also defines DPLPMTUD for datagram services; that does not mean every UDP application automatically has PMTUD. The packetization layer needs a way to determine whether the probe reached its peer, such as an ACK or a confirmation mechanism in the protocol itself.

ICMP PTB is still useful information. Packetization-layer probes add another way to check the path when ICMP is filtered or unreliable; they are not a reason to block all ICMP.

## Check a black hole one layer at a time

Start by comparing what happens with small and large packets:

| Observation | What to investigate |
| --- | --- |
| Handshake succeeds, but a large response stalls | Are large packets retransmitted? Is Fragmentation Needed/PTB blocked? |
| Direct access works, but a VPN path fails | Inner MTU, tunnel overhead, and the VPN route |
| One transfer direction works while the other stalls | PMTU, route, and ICMP in each direction |
| IPv4 and IPv6 behave differently | Routes, extensions/encapsulation, and ICMP policies for each stack |

On Linux, inspect the interface and route with <code>ip link show dev eth0</code> and <code>ip route get &lt;destination&gt;</code>. <code>tracepath -4 &lt;destination&gt;</code> or <code>tracepath -6 &lt;destination&gt;</code> may provide clues, but results can be incomplete when devices filter ICMP. A packet capture can reveal ICMP errors and retransmissions; for example, <code>tcpdump -ni eth0 'icmp or icmp6'</code>. Check whether the sender actually receives the report. On Linux, <code>ss -ti</code> can supplement this with some TCP socket metrics; the displayed fields depend on the kernel and iproute2, so it does not replace checking the route and ICMP. A large-payload ping is only an additional probe because ICMP Echo and TCP/UDP can follow different policies.

Only lower the interface MTU, tunnel MTU, or clamp MSS after identifying the bottleneck. MSS clamping may help TCP across a known tunnel, but it does not fix UDP or QUIC packets. Blocking all ICMP often removes the information needed to discover oversized packets.

## Forged ICMP and checking relevance

A forged ICMP PTB can advertise an implausibly small MTU, forcing TCP to use tiny segments and reducing performance. A TCP stack needs to check whether the message is relevant to a real connection. One important check compares the quoted packet's four-tuple and sequence number with data currently “in flight”—sent but not yet acknowledged. An old report or a packet that does not match the connection should not automatically change TCP state. RFC 5927 analyzes these ICMP attacks.

## Check your understanding

**A machine has an interface MTU of 1500. Can we conclude that each TCP segment always carries 1460 data bytes?** No. 1460 comes from a 1500-byte PMTU minus the basic IPv4 and TCP headers; a smaller path or header options reduce the payload.

**A capture shows a successful handshake but repeated loss of 588-byte packets at a link with MTU 288. The router sends a valid ICMP report, but the sender never sees it. What is a likely explanation?** A PMTU black hole: the ICMP needed by PMTUD does not reach the sender, so it has not reduced its packet size.

**Does PLPMTUD mean we should ignore Packet Too Big?** No. ICMP still reports the bottleneck; packetization-layer probes help confirm the path when the ICMP signal is unavailable or insufficient.

## Read next

See [TCP options](/en/notes/network/tcp-options-mss-window-scaling/) to understand MSS and the options in SYNs, then read [TCP connection attacks](/en/notes/network/tcp-connection-attacks-and-defenses/) to see why ICMP PTB must be validated in context.
