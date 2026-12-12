---
title: "CIDR Subnetting Through Address Calculations"
category: "Network"
tags: ["network", "ip", "cidr", "subnetting"]
description: "Calculate network prefixes bit by bit, divide a block with VLSM, and identify when routes can be aggregated."
updated: 2026-10-28
sources:
  - title: "Classless Inter-domain Routing (CIDR): The Internet Address Assignment and Aggregation Plan (RFC 4632)"
    url: "https://www.rfc-editor.org/rfc/rfc4632.html"
  - title: "Using 31-Bit Prefixes on IPv4 Point-to-Point Links (RFC 3021)"
    url: "https://www.rfc-editor.org/rfc/rfc3021.html"
translationKey: "network/cidr-subnetting-worked-examples"
---

CIDR appends a prefix length to an address, such as `/24`: the first bits are the network prefix. The remaining bits distinguish addresses within that prefix. Calculating with masks shows whether a destination is directly on the link or must be reached through a router.

## An IPv4 `/26` example

`192.0.2.70/26` has 26 network bits and 6 host bits. The `/26` mask is `255.255.255.192`. We can find the network address by applying a bitwise AND to the address and mask:

| Final octet | Binary | Meaning |
| --- | --- | --- |
| Address `.70` | `01000110` | The six lower bits belong to the host portion |
| Mask `.192` | `11000000` | The first two bits in this octet belong to the prefix |
| AND | `01000000` | This is `64`, so the network address ends in `.64` |

The block size in the final octet is `256 − 192 = 64`. Networks begin at `.0`, `.64`, `.128`, and `.192`, so `.70` belongs to `192.0.2.64/26`.

In this ordinary IPv4 broadcast subnet, `.64` is the network address, `.127` is the broadcast address, and `.65` through `.126` are typical host addresses. Some point-to-point prefixes or special configurations use different rules; do not apply the usable-host formula blindly to every environment.

## Divide a block by need: VLSM

Suppose we receive `192.0.2.0/24` and need three LANs: one for 100 hosts, one for 50, and one for 20. Each ordinary subnet needs a network and broadcast address, so we choose a block large enough for the demand and round up to a power of two.

| Host demand | Host bits needed | Prefix | Subnet range | Typical host addresses |
| --- | ---: | ---: | --- | --- |
| 100 | 7 (`2^7 − 2 = 126`) | `/25` | `192.0.2.0–192.0.2.127` | `192.0.2.1–192.0.2.126` |
| 50 | 6 (`2^6 − 2 = 62`) | `/26` | `192.0.2.128–192.0.2.191` | `192.0.2.129–192.0.2.190` |
| 20 | 5 (`2^5 − 2 = 30`) | `/27` | `192.0.2.192–192.0.2.223` | `192.0.2.193–192.0.2.222` |

Allocate the largest network first so a small block does not occupy a boundary that makes the remaining space hard to align. The `/25`, `/26`, and `/27` blocks start at boundaries matching their sizes; they do not overlap, and `192.0.2.224/27` remains for later. This is **Variable Length Subnet Masking (VLSM)**: subnets within one allocation use different prefix lengths.

The “subtract two” rule in this table applies only to ordinary IPv4 broadcast subnets. A `/31` can assign its two addresses to the two ends of a point-to-point link under RFC 3021; a `/32` represents a single address and is commonly used as a host route. Identify the link type and deployment convention before counting hosts.

## Aggregate routes only when the bits align

The networks `192.0.2.0/26` and `192.0.2.64/26` cover the consecutive range `.0–.127`. They have the same prefix length and the same first 25 bits; their remaining subnet bit differs. They can therefore be advertised together as `192.0.2.0/25`. Two other `/26` subnets, such as `.0/26` and `.128/26`, cannot form a `/25` because they are not consecutive.

Route aggregation makes routing tables smaller, but an aggregate is safe only when the advertising router can forward traffic for the entire range it covers. If a router advertises `192.0.2.0/25` but has no path for part of that range, packets for the missing part may be dropped there. Aggregation does not create connectivity; it summarizes reachability information.

## Same subnet or use a router?

The host uses its prefix and routing table to determine the path. When the selected route says the destination is on-link, the host commonly ARPs directly for the IPv4 peer. When the route specifies a next hop, the host sends the frame to that router's MAC address; the IP packet still targets the final host. A more-specific route wins by longest-prefix match; metrics and policy routing can affect the choice among competing routes.

The interface subnet mask is one input, not the whole decision. On Linux, `ip route get ADDRESS` shows which route and next hop the kernel selects for a destination.

## IPv6

IPv6 uses the same prefix-length idea, for example `2001:db8:1::/64`. IPv6 has no broadcast; Neighbor Discovery performs link-layer address resolution and other control functions. `/64` is common on LANs to support SLAAC, but site-to-site routes may use other prefix lengths.

## Check your understanding

**Which prefix contains `10.1.2.130/25`?** The block size is 128, so it belongs to `10.1.2.128/25`.

**Can `10.4.8.0/24` and `10.4.9.0/24` be aggregated into one route?** Yes. The two aligned, consecutive blocks exactly cover `10.4.8.0/23`. The router should advertise that aggregate only if it can forward traffic to both `/24` blocks.

**Does IPv6 have a broadcast address?** No.

## Further reading

Once the destination is known to be off-subnet, the routing table and longest-prefix match choose the next hop.
