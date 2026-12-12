---
title: "IP Forwarding: From a Route to the Next Hop"
category: "Network"
tags: ["network", "ip", "forwarding", "routing", "mtu"]
description: "Trace an IP packet through hosts and routers, from route lookup to the next hop, interface, and new frame."
updated: 2026-10-28
sources:
  - title: "Requirements for IP Version 4 Routers (RFC 1812)"
    url: "https://www.rfc-editor.org/rfc/rfc1812.html"
  - title: "Default Address Selection for IPv6 (RFC 6724)"
    url: "https://www.rfc-editor.org/rfc/rfc6724.html"
  - title: "Host Requirements (RFC 1122)"
    url: "https://www.rfc-editor.org/rfc/rfc1122.html"
  - title: "ip-route(8)"
    url: "https://man7.org/linux/man-pages/man8/ip-route.8.html"
translationKey: "network/ip-packet-forwarding-fragmentation"
---

IP promises only to **try to deliver a datagram**. It does not create connection state in routers, guarantee arrival or ordering, or prevent duplicates. If an application needs reliability, it uses a higher-layer mechanism such as TCP or builds one into its own protocol.

When tracing a path, separate two questions: **Where should IP send the packet next?** and **Which MAC address should the current link's frame target?** A route chooses the next hop; Ethernet or Wi-Fi carries the packet to that next hop over one link.

## How does a router handle a packet?

For a packet that must be forwarded, a router typically:

1. Validates the header and reads the destination IP address.
2. Applies policy and the routing table to find the best matching route.
3. Selects a next hop and outgoing interface; a directly connected route may need no intermediate router.
4. If the link uses layer-2 addresses, looks up the next hop's MAC in the neighbor table or resolves it with ARP/IPv6 ND.
5. Decrements IPv4 TTL or IPv6 Hop Limit. At zero, the packet is discarded; the router normally sends ICMP Time Exceeded if policy allows.
6. Creates a new link-layer frame for the outgoing link. The router does not forward the received frame unchanged.

Source and destination IP addresses usually stay the same across ordinary IP routers. NAT may change an address or port; a tunnel adds an outer IP header; some routing extensions may affect the destination address as they are processed. Treat those changes as separate mechanisms rather than basic forwarding behavior.

## Route lookup: choose the most specific matching prefix

A forwarding table maps a destination or prefix to a next hop, interface, and other attributes. A router uses **longest-prefix match**: among routes that match the destination address, the prefix with the most fixed bits wins.

For example, a table has `10.0.0.0/8 via R1` and `10.20.0.0/16 via R2`. Destination `10.20.3.4` matches both, but `/16` is more specific, so R2 wins. `0.0.0.0/0` or `::/0` is a default route: it wins only when no more-specific matching route exists. If routes have the same prefix length, metric, policy routing, ECMP, and OS/device rules can decide or distribute traffic.

A direct/on-link route sends the datagram to a host on the current link; a route with a gateway sends it to the next router. A route does not necessarily describe the whole end-to-end path: each router chooses only the next step from its own position.

## How do the IP packet and frame change at each hop?

Suppose host A sends to server B through routers R1 and R2. The IP destination normally remains B across the links. But the frame on A→R1 has R1's MAC as its destination; the frame on R1→R2 targets R2's MAC; and the frame on R2→B targets B's MAC. Each router reads the IP packet, chooses another next hop, and encapsulates it for the next link.

A switch forwards a frame on a link/VLAN using MAC addresses. A router terminates the incoming link's frame, handles the IP header, and creates a frame for the outgoing link. Thus MAC source/destination addresses usually change at every hop while end-to-end IP addresses usually do not.

## Does a host receive or forward a packet?

A host first checks whether the destination is one of its local addresses, a broadcast address, or a multicast group it has joined. A packet for the host is delivered to the next protocol using Protocol/Next Header. A packet for another destination is forwarded only when IP forwarding is enabled; an ordinary client discards it. If there is no route, a device may send ICMP Unreachable; a firewall or policy may silently discard it instead.

On Linux, `ip route get 203.0.113.10` asks the kernel which route, interface, and source it would use for an IPv4 destination. For IPv6, use `ip -6 route get 2001:db8::10`; add `from <source>` when checking a specific source address. This helps distinguish a route problem from neighbor resolution or firewall filtering.

## A machine with multiple interfaces and addresses

A multihomed host can have multiple addresses and routes. Check the selected route, outgoing interface, source address, scope, address state, and filtering policy together. An IPv6 link-local address is meaningful only on one link, so a command or application must identify the correct interface/scope.

The **strong host model** closely binds an address to its owning interface for sending and receiving; the **weak host model** permits a local address to be received or used through another interface. These are behavioral models, not identical settings on every operating system. Actual behavior depends on the OS, configuration, firewall, and routing policy; verify the running system instead of assuming a default.

If an application does not choose a source address, the OS selects one that fits the route and destination. IPv6 has default rules in RFC 6724: consider reachability, scope, whether an address is preferred or deprecated, policy labels, interface, and common prefix; an administrator or application can adjust policy. Privacy policy can also affect the choice between temporary and stable addresses. When DNS returns several addresses, the application decides how to order IPv4/IPv6 attempts. Thus, “there is a route to the server” does not guarantee that a connection uses the intended source address or address family.

## Fragmentation and packet size

If an IPv4 datagram is larger than the outgoing link MTU, a router may fragment it when DF does not prohibit fragmentation and the device permits it. The destination reassembles the fragments; losing one can make the entire datagram unusable. An IPv6 router does not fragment a packet in transit: the source receives ICMPv6 Packet Too Big, reduces packet size, or creates a Fragment header itself when the protocol requires it.

Modern systems generally try to avoid unexpected IP fragmentation with PMTUD/PLPMTUD and appropriate packet sizing. Required ICMP errors must reach the sender; blocking them can let a small handshake succeed while large data stalls. See [IPv4 fragmentation](/en/notes/network/ipv4-fragmentation-details/) and [Path MTU Discovery](/en/notes/network/path-mtu-discovery-black-hole/) for the details.

## Summary

- A route lookup chooses the next hop for one segment; the packet does not carry a complete route through every router.
- Longest-prefix match selects the most specific route; metric/policy resolve remaining ties.
- A router decrements TTL/Hop Limit and creates a new frame for the outgoing interface.
- The link's destination MAC identifies its next hop; the IP destination usually remains the final host.
- A host forwards packets for other destinations only when configured as a router.
- Multihoming requires checking route, source address, interface, scope, and policy together.
- A smaller MTU can lead to ICMP, PMTUD, or fragmentation; IPv6 routers do not fragment.

## Check your understanding

**Destination is `10.20.3.4`; routes `/8` and `/16` both match. Which route wins?** `/16`, because it is longer and more specific.

**After the first router, is the Ethernet destination still the source host's MAC?** No. Each link targets that link's next-hop MAC.

**If a host owns a local address on one interface, does it always accept packets for it from every interface?** No. That depends on host model, OS, and policy.

**If an IPv6 packet is too large for the next link, does the router fragment it?** No. The router reports Packet Too Big; the sender adjusts packet size or fragments when needed.

## Further reading

For the individual header fields and checksum, read [IPv4 and IPv6 headers](/en/notes/network/ipv4-header-and-options/).
