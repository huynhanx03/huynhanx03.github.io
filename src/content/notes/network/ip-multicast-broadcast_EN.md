---
title: "Broadcast, multicast, and IGMP/MLD"
category: "Network"
tags: ["network", "multicast", "broadcast", "igmp"]
description: "Distinguish broadcast from multicast, understand IP-to-MAC mapping, and learn forwarding scope on a LAN."
updated: 2026-10-28
sources:
  - title: "Host Extensions for IP Multicasting (RFC 1112)"
    url: "https://www.rfc-editor.org/rfc/rfc1112.html"
  - title: "IPv6 Addressing Architecture (RFC 4291)"
    url: "https://www.rfc-editor.org/rfc/rfc4291.html"
  - title: "IPv6 Multicast Address Scopes (RFC 7346)"
    url: "https://www.rfc-editor.org/rfc/rfc7346.html"
  - title: "Unicast-Prefix-based IPv6 Multicast Addresses (RFC 3306)"
    url: "https://www.rfc-editor.org/rfc/rfc3306.html"
  - title: "Embedding the Rendezvous Point (RP) Address in an IPv6 Multicast Address (RFC 3956)"
    url: "https://www.rfc-editor.org/rfc/rfc3956.html"
  - title: "Updates to the IPv6 Multicast Addressing Architecture (RFC 7371)"
    url: "https://www.rfc-editor.org/rfc/rfc7371.html"
  - title: "A Method for Generating Link-Scoped IPv6 Multicast Addresses (RFC 4489)"
    url: "https://www.rfc-editor.org/rfc/rfc4489.html"
  - title: "Internet Group Management Protocol, Version 3 (RFC 9776)"
    url: "https://www.rfc-editor.org/rfc/rfc9776.html"
  - title: "Multicast Listener Discovery Version 2 (RFC 9777)"
    url: "https://www.rfc-editor.org/rfc/rfc9777.html"
  - title: "IPv4 Multicast Guidelines (RFC 5771)"
    url: "https://www.rfc-editor.org/rfc/rfc5771.html"
  - title: "Changing the Default for Directed Broadcasts in Routers (RFC 2644)"
    url: "https://www.rfc-editor.org/rfc/rfc2644.html"
translationKey: "network/ip-multicast-broadcast"
---

Unicast, anycast, multicast, and broadcast differ in how the network identifies receivers. Unicast targets one interface; anycast assigns one address to multiple locations while routing selects one suitable destination; multicast targets a group of interfaces that registered interest; IPv4 broadcast targets every node within a broadcast scope. IPv6 has no broadcast.

Multicast is useful when one stream has many receivers. The sender transmits to a group, and the network can replicate packets at the branches that need them. This does not mean every network supports multicast across routers: LAN membership and multicast routing are separate parts.

## Multicast groups

IPv4 multicast uses `224.0.0.0/4`; IPv6 uses `ff00::/8`. A group address is not an ordinary host address. Membership is associated with an interface: a process can join the same group on multiple interfaces or choose sources to accept or exclude. A process can also send to a group without joining it.

An IPv6 multicast address starts with `ff`; the next bits describe flags and **scope**—for example, `ff02` is link-local and `ff0e` is global scope. The remaining bits usually carry a group ID, but some allocation schemes divide them differently to carry additional information. So one bit diagram cannot explain every address. Bits once shown as reserved in older diagrams were later defined as generic flags by RFC 7371.

For a multicast format based on a unicast prefix, the current field layout is:

```text
| ff (8) | ff1: flags (4) | scope (4) | ff2: flags (4) | reserved (4) |
| prefix length (8) | unicast prefix (64) | group ID (32) |
```

`prefix length` says how many bits in the prefix field are meaningful, up to 64. RFC 7371 defines `ff2` from bits that were previously reserved; the remaining four `reserved` bits are still handled according to the relevant format. Embedded-RP uses some flags/fields under its own rules, so decode an address only after identifying its format.

### A group address can encode a prefix or rendezvous point

RFC 3306 allows an IPv6 multicast group to be based on an organization’s unicast prefix. **P=1** indicates that a prefix is embedded; **T=1** marks a transient address under the format's rules. A field gives the prefix length, followed by the prefix and group ID. This lets an organization derive multicast group space alongside its unicast allocation. The RFC 3306 SSM format sets `plen=0` and the prefix field to zero, producing the range `ff3x::/32`; the packet's source address identifies the sender, and `x` is the scope. This is one standardized format, not a rule that every multicast group contains a prefix.

RFC 3956 defines **Embedded-RP** for ASM/PIM-SM: **R=1** indicates that the group address encodes how to find the RP. The format keeps the unicast prefix and its length; an **RIID** field carries the RP's interface ID, which routers use to reconstruct its unicast address. The RFC's example `ff7x:y20:2001:db8::/64` maps to RP `2001:db8::y`: `x` is the scope, `y` is the RIID, and `0x20` is a prefix length of 32. RFC 7371 updates how the flags and bits once labeled “reserved” are interpreted; early RFC 3306/RFC 3956 diagrams should not be copied as if every bit were still reserved. A group is processed as Embedded-RP only if the relevant routers support that scheme; the address alone does not guarantee a multicast path or an operational RP.

RFC 4489 also describes a specialized format for multicast scoped only to a link:

```text
| ff (8) | flags=0011 (4) | scope=1 or 2 (4) | reserved=0 (8) | plen=255 (8) | link-local IID (64) | group ID (32) |
```

The IID must come from a link-local address that has passed Duplicate Address Detection. That scheme applies only to link-local or narrower scope; it is not a way to create site/global groups. When reading address diagrams in a book, recognize the idea that an address can carry allocation information, then check the current RFC before decoding its bits.

On Ethernet, IP multicast maps directly to a multicast MAC address instead of using ARP for each member. IPv4 uses `01:00:5e` plus the low 23 bits of the group address; because only 23 bits are used, **32 different IPv4 multicast addresses can map to the same MAC**. IPv6 uses `33:33` plus the low 32 bits, so many IPv6 groups also share a MAC. A NIC may filter MACs using a limited table or hash, so frames outside the desired IP group can sometimes be delivered up the stack for IP to inspect and discard. A multicast MAC only helps receive a link-layer frame; it does not prove the host joined the exact IP group.

IGMP for IPv4 and MLD for IPv6 let hosts and routers exchange link membership information. A switch can snoop these messages to forward multicast only to ports with receivers, but behavior depends on device and configuration.

## Link-local scope and multicast routing

Scope answers how far a multicast packet may travel. In IPv6, the scope field is part of the multicast address: `ff02` is link-local and `ff0e` is global scope; routers must not forward a packet beyond its indicated scope. In IPv4, `224.0.0.0/24` is reserved for link-local multicast, while `239.0.0.0/8` is an administratively scoped range commonly used inside a configured domain. These examples do not enable routing or extend reach by themselves.

In **any-source multicast (ASM)**, a receiver joins a group and may receive streams from multiple senders. In **source-specific multicast (SSM)**, a receiver selects a source and group, making the desired stream explicit and reducing some ASM complexity. These are membership and forwarding semantics; a group address does not guarantee Internet multicast routing or support from every router.

IPv4 has multicast ranges and two distinct broadcast forms. Limited broadcast `255.255.255.255` is for the local link. A subnet-directed broadcast has all host bits set and targets a particular subnet; routers must block receiving and forwarding it by default unless an administrator explicitly enables it, reducing amplification risk. The source address of a broadcast packet remains the sender's unicast address.

Multicast is common for discovery, internal streaming, and control protocols, but Internet multicast routing is not as widespread as unicast. Many applications use CDNs or application-layer replication instead.

## IPv4 broadcast

IPv4 has **limited broadcast** (`255.255.255.255`) for the local link and **subnet-directed broadcast** with all host bits set to one. Ethernet broadcast uses the MAC address `ff:ff:ff:ff:ff:ff`; every NIC in the broadcast domain must consider the frame. Routers do not forward limited broadcasts to another network; RFC 2644 blocks directed broadcasts by default unless an administrator explicitly enables them. Because every host receives the same request, many hosts can reply and create a large response burst. Some socket APIs also require an application to enable broadcast permission such as `SO_BROADCAST`, helping prevent accidental spread.

Broadcast is simple and useful when receiver addresses are unknown, but affects every host in scope. Multicast is more complex because it needs membership and forwarding state; in return, traffic primarily reaches links/hosts with listeners. TCP is a connection between two unicast endpoints; broadcast and multicast are commonly used with UDP or ICMP, not TCP.

## Which device receives a multicast frame?

Reception happens across multiple layers: the switch chooses which ports receive a frame (possibly using IGMP/MLD snooping); the NIC filters destination MACs (with possible false positives from hash/capacity); the driver/IP stack checks the group address; finally, transport filters the port and socket membership or source filters. Since IP-to-MAC mapping is not one-to-one, a NIC receiving a frame does not mean the application receives its datagram.

## Limits of broadcast

Broadcast can create unnecessary processing and is usually not forwarded by routers. IPv6 has no broadcast; related functions use multicast or anycast according to the protocol. Reducing a broadcast domain through VLANs controls scope but does not solve every performance issue.

## Summary

- Unicast targets one interface; anycast routes to one of multiple interfaces with the same address; multicast targets a group; IPv4 broadcast targets every node in scope.
- IGMP/MLD track membership for IPv4/IPv6.
- Switch snooping and multicast routers require support and configuration.
- Joining a group on a LAN does not imply multicast routes across the whole network.
- IPv6 uses multicast instead of broadcast.
- Some IPv6 multicast formats encode a unicast prefix or RP information; RFC 7371 updated the meaning of the flags.
- IP multicast-to-MAC mapping is not unique; NICs and higher layers continue filtering.
- IPv4 mapping uses 23 low bits; IPv6 uses 32, so MAC collisions are normal.
- Broadcast is simple but makes every host in scope process traffic; multicast needs membership state.

## Check your understanding

**Is a multicast packet always sent to every host like a broadcast?** No. The network may filter by membership.

**Does IPv6 have a broadcast address?** No. The protocol uses multicast for related functions.

**Does IGMP route multicast across the Internet?** No. IGMP manages membership on a link; routing is a separate function.

**Is anycast the same as multicast?** No. Anycast selects one destination through routing; multicast distributes to group members.

**Does seeing a multicast frame at the NIC prove that an application joined the right group?** No. IP-to-MAC mappings can collide, so the IP stack and socket still filter.

## Read next

After IP and the control plane, the Transport Layer topic moves to UDP/TCP communication between processes.
