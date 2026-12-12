---
title: "IP addresses, subnets, and CIDR"
category: "Network"
tags: ["network", "ip", "subnet", "cidr"]
description: "Read prefixes, determine whether addresses share a network, and distinguish interface addresses from network/broadcast addresses."
updated: 2026-10-28
sources:
  - title: "Classless Inter-domain Routing (CIDR) (RFC 4632)"
    url: "https://www.rfc-editor.org/rfc/rfc4632.html"
  - title: "Address Allocation for Private Internets (RFC 1918)"
    url: "https://www.rfc-editor.org/rfc/rfc1918.html"
  - title: "IPv4 Special-Purpose Address Space (IANA Registry)"
    url: "https://www.iana.org/assignments/iana-ipv4-special-registry/iana-ipv4-special-registry.xhtml"
  - title: "IPv6 Special-Purpose Address Space (IANA Registry)"
    url: "https://www.iana.org/assignments/iana-ipv6-special-registry/iana-ipv6-special-registry.xhtml"
  - title: "Unique Local IPv6 Unicast Addresses (RFC 4193)"
    url: "https://www.rfc-editor.org/rfc/rfc4193.html"
  - title: "Deprecating Site Local Addresses (RFC 3879)"
    url: "https://www.rfc-editor.org/rfc/rfc3879.html"
translationKey: "network/ip-addressing-subnets-cidr"
---

An IP address is assigned to an interface and must be read together with its prefix length. A machine may have several interfaces, several addresses on one interface, or virtual addresses; an IP therefore does not identify a machine or user by itself. The prefix says how many leading bits identify the network; the remaining bits distinguish addresses within the prefix. CIDR writes this as `address/prefix`, for example `192.0.2.17/24`.

## IPv4 address classes: the old scheme

Before CIDR, IPv4 addresses were commonly divided into **address classes**. The leading bits identified a class, and each unicast class had a fixed network/host boundary:

| Class | Leading bits | Historical address range | Default boundary | Role |
| --- | --- | --- | --- | --- |
| A | `0` | `0.0.0.0`–`127.255.255.255` | `/8` | Unicast; `0/8` and `127/8` have special purposes and are not ordinary host ranges |
| B | `10` | `128.0.0.0`–`191.255.255.255` | `/16` | Unicast |
| C | `110` | `192.0.0.0`–`223.255.255.255` | `/24` | Unicast |
| D | `1110` | `224.0.0.0`–`239.255.255.255` | No network/host split like A–C | IPv4 multicast |
| E | `1111` | `240.0.0.0`–`255.255.255.255` | Not an ordinary unicast subnet | Mostly reserved; `255.255.255.255` is limited broadcast |

Classes A, B, and C offered blocks that were too large or too small for many organizations. CIDR replaced class-derived boundaries with an explicit prefix such as `/19` or `/27`. On a current network, read the prefix and route instead of guessing a class from the first octet. This table helps explain older books, configurations, and the term “classful”; it is not a method for designing new subnets.

## How does a prefix help a router choose a path?

The prefix length is required to understand an address's scope. For example, `10.1.2.3/24` says that the first 24 bits are the prefix; `10.1.2.3` alone does not tell us which addresses share its subnet. CIDR lets networks use blocks of different sizes instead of forcing them into a few fixed sizes.

A router matches the destination address against prefixes in its routing table. If several routes match, longest-prefix match prefers the most specific route; consecutive prefixes can be combined only when their bits align exactly. The prefix therefore affects the selected route, the next hop traffic uses, and the number of routes that must be advertised.

## Calculating an IPv4 prefix

IPv4 has 32 bits. A `/24` keeps 24 network bits and leaves 8 host bits. Its subnet mask is `255.255.255.0`; the network address for `192.0.2.17/24` is `192.0.2.0`, with host bits set to zero.

A shorter prefix has more host bits and covers a larger range. The number of usable host addresses depends on the prefix and convention; `/31` can be used for point-to-point links under an RFC, and `/32` represents a host route. Avoid the simplistic rule “always subtract two” for every prefix.

## Which path does an address in the same prefix take?

A host uses its prefix and routing table to find a route to the destination. When the matching route says the destination is on-link, the host finds the peer's link-layer address and sends a frame directly. When the route specifies a next hop, the frame goes to a router; the IP packet still carries the final host's IP address. Longest-prefix match prefers the route with the longest prefix, while metrics and policy routing may choose among routes that otherwise match.

For example, a host at `192.0.2.10/24` sending to `192.0.2.80` usually has a connected `/24` route marking the destination as on-link, so ARP finds the peer's MAC. When sending to `198.51.100.20`, the host looks up a route; if no more-specific route exists, the default route selects a gateway and ARP finds that gateway's MAC. On Linux, `ip route get ADDRESS` shows the actual route for a destination.

## Private, shared, and special-use addresses

Several IPv4 ranges have commonly encountered purposes:

| Prefix | Purpose | What to remember |
| --- | --- | --- |
| `10.0.0.0/8`, `172.16.0.0/12`, `192.168.0.0/16` | Private use under RFC 1918 | Organizations may reuse them; they are not globally unique |
| `127.0.0.0/8` | Loopback | Packets sent there return to the local host |
| `169.254.0.0/16` | Link-local | Meaningful on a local link; routers do not forward it as Internet traffic |
| `100.64.0.0/10` | Shared address space | Common between customers and providers; it is not an RFC 1918 range |
| `192.0.2.0/24`, `198.51.100.0/24`, `203.0.113.0/24` | Documentation | For examples and documentation, not real Internet services |

These are common examples, not the entire list. IANA maintains separate IPv4 and IPv6 special-purpose registries, along with multicast registries. Each entry records whether it may be a source or destination and whether it can be forwarded, so the label “special” alone does not fully describe its routing behavior. Private ranges may be routed inside an organization but are not globally unique. A network commonly uses NAT to connect such addresses to the Internet; NAT does not replace firewall policy.

IPv6 also has commonly used ranges: `::` is unspecified, `::1` is loopback, `fe80::/10` is link-local, `fc00::/7` is unique-local, `2001:db8::/32` is for documentation, and `ff00::/8` is multicast. Within unique-local space, locally assigned addresses use `fd00::/8`. Check the IANA registry for each range's current routing properties.

IPv6 has 128 bits and also uses prefix notation. A link-local address is meaningful only on its link; global unicast may be routed according to policy; multicast sends to a group. IPv6 has no broadcast. Address compression, multiple scopes, and autoconfiguration have their own rules; see [IPv6 addresses and autoconfiguration](/en/notes/network/ipv6-addressing-autoconfiguration/).

## Subnetting for a real problem

When dividing a prefix, determine the number of networks, hosts per network, growth needs, and allowed subnets. Variable Length Subnet Masking lets an organization use different prefix lengths. Route aggregation combines consecutive prefixes to reduce entries, but only when the blocks satisfy bit-alignment requirements.

Prefixes are allocated through administrative levels: global coordinating bodies delegate to regional registries, then to ISPs or organizations, and finally to networks and interfaces. **Provider-aggregatable (PA)** addresses are usually easy to aggregate into an ISP prefix and reduce global routing, but changing providers may require renumbering. **Provider-independent (PI)** space offers more flexibility when changing providers, but independent advertisement may increase route count and requires provider support. Multihoming therefore balances redundancy, provider mobility, and routing-table impact; having multiple addresses alone does not provide failover without policy and routing configuration.

**Anycast** uses the same unicast address advertised from multiple locations. Routing sends a packet to one suitable location according to topology and policy, often the nearest by metric rather than geographic distance. Anycast differs from multicast, which delivers to members of a group.

An incorrect prefix causes subtle failures: a host may think a peer is on-link and ARP unsuccessfully, or think it is remote and send the packet to a gateway. When debugging, check address, prefix, route, and neighbor table together.

## Summary

- An IP address needs a prefix to determine its network scope.
- Same-prefix traffic is sent on-link; other traffic uses a router.
- The next-hop MAC and destination IP serve different roles.
- Private addresses commonly need NAT for Internet access, but do not secure a host by themselves.
- IPv6 uses 128-bit addresses with prefix lengths and distinct neighbor and autoconfiguration behavior.
- Classes A–E are historical; modern networks use explicit CIDR prefixes.

## Check your understanding

**What is the network address of `192.0.2.17/24`?** `192.0.2.0/24`.

**When sending to a host outside the subnet, is the Ethernet destination the final host's MAC?** Usually it is the next-hop gateway's MAC on the current link.

**Does a private IP mean the machine is safe from the Internet?** No. Firewall policy and network architecture are still needed.

## Read next

Before an IP packet reaches a router, the link layer must forward its frame across the LAN using Ethernet or Wi-Fi.
