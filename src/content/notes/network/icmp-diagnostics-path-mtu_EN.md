---
title: "ICMP, ping, traceroute, and Path MTU Discovery"
category: "Network"
tags: ["network", "icmp", "diagnostics", "pmtud"]
description: "Understand how ICMP reports IP conditions, read ping and traceroute results, and diagnose large packets lost along a path."
updated: 2026-10-28
sources:
  - title: "Internet Control Message Protocol (RFC 792)"
    url: "https://www.rfc-editor.org/rfc/rfc792.html"
  - title: "Requirements for Internet Hosts — Communication Layers (RFC 1122)"
    url: "https://www.rfc-editor.org/rfc/rfc1122.html"
  - title: "Requirements for IP Version 4 Routers (RFC 1812)"
    url: "https://www.rfc-editor.org/rfc/rfc1812.html"
  - title: "ICMP Router Discovery Messages (RFC 1256)"
    url: "https://www.rfc-editor.org/rfc/rfc1256.html"
  - title: "Internet Control Message Protocol (ICMPv6) (RFC 4443)"
    url: "https://www.rfc-editor.org/rfc/rfc4443.html"
  - title: "Recommendations for Filtering ICMPv6 Messages in Firewalls (RFC 4890)"
    url: "https://www.rfc-editor.org/rfc/rfc4890.html"
  - title: "IPv6 Path MTU Discovery (RFC 8201)"
    url: "https://www.rfc-editor.org/rfc/rfc8201.html"
  - title: "Datagram Packetization Layer Path MTU Discovery (RFC 8899)"
    url: "https://www.rfc-editor.org/rfc/rfc8899.html"
translationKey: "network/icmp-diagnostics-path-mtu"
---

A connection can complete its handshake and then stall while transferring a file or large response. Checking only the application may not be enough: a packet may have been dropped by a router, while the message explaining why never reached the sender. ICMP is one way IP reports such conditions.

## Where does ICMP fit?

ICMP is carried inside IP. IPv4 marks this payload with Protocol `1`; IPv6 uses Next Header `58`. An ICMP message has a Type that identifies its function, a Code that refines the reason, and a checksum that detects corrupted data. The ICMPv6 checksum also includes the IPv6 pseudo-header, binding the message to its source and destination addresses.

ICMP does not make IP reliable. A packet dropped because a queue is congested commonly does not generate a corresponding ICMP error; both ICMP and the packet carrying application data can be lost or filtered. The transport and application layers still need to handle packet loss, timeouts, and retries.

Messages fall into two broad groups: **errors**, which report that IP could not process or forward a packet as intended; and **informational/control messages**, which support exchanges such as Echo, Neighbor Discovery, and multicast management. ICMPv6 also carries functions required for IPv6 operation, so it is more than an auxiliary protocol used by `ping`.

An error message usually includes the header of the packet that caused it and some of the original data. The receiver uses this quoted portion to identify the related protocol, addresses, and ports. The kernel can then deliver the error to the right socket or update path information. ICMP extensions can add details such as an interface or MPLS label, but not every error type or device supports those extensions.

## What does ping test?

`ping` sends an ICMP Echo Request and waits for an Echo Reply. In ICMPv4, these messages have Type `8` and `0`; in ICMPv6 they are `128` and `129`. An Identifier distinguishes running `ping` processes; a Sequence Number helps reveal replies that are lost, duplicated, or received out of order. If a request includes payload data, the reply returns that data so the program can compare it.

The time from sending a request to receiving its reply is the **round-trip time (RTT)**. It combines the time in both directions and processing at both endpoints; it does not give the one-way delay by itself.

Suppose `ping` to a gateway gets consistent replies within a few milliseconds, but an HTTPS connection to a server times out. The ping result shows that Echo works over one path and one policy. It does not prove that DNS is correct, the TCP port is open, TLS completes, or the application responds. A firewall may allow Echo and block HTTPS, or do the reverse.

Treat ping as a useful small probe, not a verdict on the entire connection. Pinging an IPv4 broadcast address may also cause many hosts to reply; do not do this casually because it creates traffic across the broadcast domain.

## How does traceroute reveal each step?

Traceroute sends probes with an increasing IPv4 TTL or IPv6 Hop Limit. A router decrements the value when forwarding. When it expires before the packet reaches its destination, the router commonly drops the packet and sends ICMP Time Exceeded to the source. A probe with TTL 1 often reveals the first hop; TTL 2 travels one hop farther, and the process continues.

A line such as `1 192.0.2.1 2.3 ms` means the probe received a response associated with the first hop, from source address `192.0.2.1`, with a measured RTT of about 2.3 ms. If you see `*`, the tool did not receive a response before its timeout. A router may not respond, a firewall may filter the message, or its control plane may rate-limit replies; `*` does not prove that the router dropped all traffic to the destination.

When a probe reaches the destination, the response that ends the trace depends on the probe type: UDP to a port with no listener may receive Port Unreachable; an ICMP Echo probe may receive Echo Reply; a TCP-based trace may receive a TCP response. Tools may choose different probes and ports, so different traceroute modes can encounter different policies. ECMP can also select different paths for different probes. The ICMP reply may return over a different path than the probe took.

On Linux, `tracepath -4 <destination>` and `tracepath -6 <destination>` can help observe the route and MTU information; `traceroute` also has options for selecting probe types. Results depend on the tool version, access rights, and network policy. Packet captures at both ends help determine whether a probe left the host and whether a reply returned.

## Where does IPv4 Router Discovery appear?

ICMPv4 also defines a separate Router Discovery mechanism: a host sends Router Solicitation type `10`, and routers send Router Advertisement type `9` with their addresses and preferences. This differs from RS/RA in ICMPv6. On today's IPv4 networks, the default gateway is more commonly configured statically or learned through DHCP; Router Discovery is less common, but may appear in packet captures or protocol references. Do not confuse ICMPv4 type `9` with ICMPv6 Router Advertisement type `134`.

## How do large packets involve ICMP?

The MTU of a network card describes only the first link. A path may contain a smaller link or a tunnel that needs space for additional headers. If a packet exceeds the **Path MTU (PMTU)**, a router cannot send it over the next link as requested by the sender.

In IPv4, a router may send Destination Unreachable type 3/code 4, commonly called *Fragmentation Needed*, when the DF flag prevents it from fragmenting the packet. In IPv6, the router sends Packet Too Big (PTB), type 2; an IPv6 router does not fragment packets in transit. The sender uses the reported MTU to reduce packet size. If PTB or Fragmentation Needed is blocked, a small exchange may work while large data stalls: this is a **PMTU black hole**.

For example, the TCP handshake uses small packets and succeeds. The server then sends a larger segment than a hidden MTU inside a VPN; a router drops the segment and sends PTB, but a firewall blocks PTB. The sender does not learn to reduce its packet size, so it retransmits the large data while the user sees the page loading indefinitely. See [Path MTU Discovery](/en/notes/network/path-mtu-discovery-black-hole/) to follow PMTUD, PLPMTUD, and a diagnostic workflow.

## Why does IPv6 need ICMPv6 for other tasks?

IPv6 uses ICMPv6 for Router Solicitation/Advertisement to discover routers and receive configuration; Neighbor Solicitation/Advertisement to find link-layer addresses and maintain reachability; and MLD to manage multicast membership. These functions have dedicated notes: [ARP and Neighbor Discovery](/en/notes/network/arp-and-neighbor-discovery/) explains NS/NA, RS/RA, and the cache; [IGMP/MLD](/en/notes/network/multicast-membership-igmp-mld/) explains multicast membership.

Therefore, a firewall should not block all ICMPv6 with one general rule. Policy needs to account for the device's role—host, router, edge firewall, or bridge switch—the message type, direction, and whether traffic is link-local or in transit. Echo can be limited as needed, while messages required for PMTUD and IPv6 operation still need to pass on the right path. [The ICMP error note](/en/notes/network/icmp-errors-and-rate-limits/) explains Type/Code, rate limiting, and safer filtering in more detail.

## Check your understanding

**Ping succeeds, but the application cannot connect. What do we know?** Echo received a reply over the tested path and policy. We do not know whether DNS, the application port, TLS, or the server is healthy; check each step of the application flow.

**Traceroute shows `*` at hop 3. Can we conclude that hop drops packets to the destination?** Not yet. It may simply not answer probes or may rate-limit ICMP. Compare probes at later hops and check the application traffic separately.

**IPv6 works with small packets, but large data stalls. Which message should be checked first?** Check ICMPv6 Packet Too Big and its return path to the sender. A router must report an oversized packet so the sender can reduce its size; blocking PTB can create a PMTU black hole.

The key is to distinguish **the probe's path** from **the application's path**. ICMP provides useful evidence, but it must be read together with packet type, flow state, and the policy along the path.
