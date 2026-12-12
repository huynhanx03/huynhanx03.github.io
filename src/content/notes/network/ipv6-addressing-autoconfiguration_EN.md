---
title: "IPv6: addresses, scope, and autoconfiguration"
category: "Network"
tags: ["network", "ipv6", "slaac", "addressing"]
description: "Read IPv6 addresses, distinguish link-local/global/multicast scope, and understand SLAAC and DHCPv6."
updated: 2026-10-28
sources:
  - title: "A Recommendation for IPv6 Text Representation (RFC 5952)"
    url: "https://www.rfc-editor.org/rfc/rfc5952.html"
  - title: "IP Version 6 Addressing Architecture (RFC 4291)"
    url: "https://www.rfc-editor.org/rfc/rfc4291.html"
  - title: "Uniform Resource Identifier (URI): Generic Syntax (RFC 3986)"
    url: "https://www.rfc-editor.org/rfc/rfc3986.html"
  - title: "Unique Local IPv6 Unicast Addresses (RFC 4193)"
    url: "https://www.rfc-editor.org/rfc/rfc4193.html"
  - title: "Semantics of the IPv6 Interface Identifier (RFC 7217)"
    url: "https://www.rfc-editor.org/rfc/rfc7217.html"
  - title: "Temporary Address Extensions for Stateless Address Autoconfiguration in IPv6 (RFC 8981)"
    url: "https://www.rfc-editor.org/rfc/rfc8981.html"
  - title: "Default Address Selection for IPv6 (RFC 6724)"
    url: "https://www.rfc-editor.org/rfc/rfc6724.html"
  - title: "Happy Eyeballs Version 2 (RFC 8305)"
    url: "https://www.rfc-editor.org/rfc/rfc8305.html"
translationKey: "network/ipv6-addressing-autoconfiguration"
---

IPv6 uses 128-bit addresses divided into eight 16-bit groups called hextets. CIDR prefixes record how many leading bits belong to the prefix, such as `/64`. An address can have several equivalent text forms, so a consistent convention is useful when displaying it.

## Write the same address consistently

The recommended text rules in RFC 5952 make addresses easier to read and compare:

1. Remove leading zeroes from each hextet; write an all-zero group as `0`.
2. Use lowercase hexadecimal letters.
3. Use `::` for the longest run of zero hextets. If multiple runs have the same length, use the leftmost one. Do not use `::` to replace a single zero hextet.
4. Use `::` at most once in an address; multiple uses would leave the number of omitted zero groups ambiguous.

For example, these two strings represent the same value:

```text
2001:0DB8:0000:0000:0001:0000:0000:0012
2001:db8::1:0:0:12
```

There are two equally long runs of zeroes, so the shortened form uses the first. An address with one isolated zero hextet, such as `2001:db8:0:1:2:3:4:5`, keeps that `0` group. Parsers must still accept other valid forms; canonical spelling standardizes output without changing the 128-bit value.

When an IPv6 literal has a port in a URI, enclose the address in brackets so its `:` characters are not confused with the port separator: `https://[2001:db8::1]:8443/`.

An IPv4-mapped IPv6 address such as `::ffff:192.0.2.1` represents an IPv4 address under a defined prefix and commonly appears at API or socket boundaries. When you see one, determine whether the application is using IPv4 or IPv6 at the network layer instead of relying on the address string alone.

A `/64` is common for a LAN subnet, but link type and architecture can create exceptions.

## Common address types

- **Global unicast:** can be routed globally according to policy.
- **Link-local (`fe80::/10`):** meaningful only on a link and commonly appears automatically on an IPv6 interface.
- **Unique local (`fc00::/7`):** used within a local scope; `fd00::/8` is commonly generated for local assignment, while `fc00::/8` is reserved for a different future allocation mechanism.
- **Multicast (`ff00::/8`):** sends to a group; IPv6 does not use broadcast like IPv4.
- **Loopback (`::1`):** a host communicates with itself.

An interface can have multiple addresses with different scopes and lifetimes. Temporary or privacy addresses may change according to operating-system policy.

A special-purpose label does not guarantee that an address is routable everywhere. Routers, firewalls, and local policy determine reachability; the appropriate IANA registry records properties of registered prefixes.

An Interface Identifier (IID) is the low-order part of some IPv6 unicast addresses, but current hosts need not derive it from a MAC address. A host can create a stable opaque IID for a prefix to make device addresses harder to correlate across networks; RFC 7217 describes stable, prefix-specific addresses. Privacy extensions in RFC 8981 create temporary addresses to reduce tracking across long-lived connections. An interface can therefore keep a stable address for incoming reachability and temporary addresses as sources for outgoing connections; lifetimes and source selection follow OS policy.

## Router Advertisement: routers, prefixes, and options

A host may send a Router Solicitation to request a Router Advertisement (RA), or wait for periodic advertisements. An RA announces a router lifetime (how long the host may use the router as a default next hop), prefixes, and link parameters. A router lifetime of zero means that router must not be used as a default router; it does not by itself disable other prefix options in the same RA.

In the Prefix Information option, the **L** flag says the prefix may be used for on-link determination; the **A** flag says it may be used for SLAAC address configuration. These roles are independent. The valid lifetime limits how long a prefix/address remains valid; a shorter preferred lifetime can deprecate an address before it fully expires. A host should not assume “same prefix” means on-link without confirming information.

An RA may carry an MTU, route information, recursive DNS server (RDNSS), and DNS search list (DNSSL) when routers and clients support them. So if IPv6 has an address but name resolution fails or route selection is wrong, inspect the actual RA in a capture and the host policy, not only the M/O flags. DHCPv6 can provide additional information or addresses according to policy; the default router is normally still discovered through RA.

RS and RA are ICMPv6 Neighbor Discovery messages. ND messages use Hop Limit 255, which receivers check to constrain them to the link; this is not authentication. A rogue RA on the same LAN can advertise a fake router, prefix, or DNS server, so enterprise networks may need RA Guard or equivalent switch controls and monitoring of permitted routers.

IPv6 Neighbor Discovery uses ICMPv6; blocking all ICMPv6 often breaks essential functions. A host needs prefix, router, and neighbor mappings to send packets.

## Dual stack and transition

Dual stack runs IPv4 and IPv6 side by side. A client can receive both A and AAAA records; address ordering and connection attempts depend on host/application policy. An application having an IPv6 address does not prove that its IPv6 path to the service works.

NAT64/DNS64 and tunnels support some transition scenarios but add dependencies and constraints. Prefer native dual stack where possible, then test DNS, firewalls, MTU, and telemetry for both address families. The note [NAT64 and DNS64: Connecting IPv6 to IPv4 Services](/en/notes/network/nat64-dns64-translation/) traces the path from a synthetic DNS answer to packet translation at the translator.

## How does a host select source and destination addresses?

An IPv6 interface commonly has link-local, stable, temporary, or deprecated addresses at the same time. If an application does not specify a source address, the host selects one that fits the destination and route. RFC 6724 describes the default rules: avoid unusable addresses, prefer an appropriate scope, a non-deprecated address, a suitable interface/route, a matching policy label, and a longer common prefix. Its default rules also prefer a temporary source address when appropriate; administrator or application policy can change the order. Privacy settings therefore affect whether a stable or temporary source is selected.

A destination may also have several IPv6 addresses or both IPv4 and IPv6 addresses. The host orders candidates based on reachability, scope, and policy; an application may stagger connection attempts so one broken path does not make the user wait too long. **Happy Eyeballs v2** standardizes one way to organize attempts across address families, but it does not replace route lookup, source selection, or PMTUD.

When debugging, inspect candidate addresses, routes, and the actual source together. On Linux, `ip -6 addr show dev eth0` lists interface addresses; `ip -6 route get 2001:db8::20` asks the kernel which route and source it would choose. If a name has both A and AAAA records, compare the IPv4 and IPv6 paths separately instead of only checking that DNS responded.

## Summary

- IPv6 addresses are 128 bits; an interface may have several addresses.
- Link-local, global, unique-local, multicast, and loopback addresses have different scopes.
- SLAAC uses prefixes from RAs; DHCPv6 participates according to configuration.
- In an RA, L says a prefix may be on-link; A says it may be used for SLAAC.
- RAs may provide a default router, MTU, routes, and DNS options; each lifetime applies to its own field.
- Neighbor Discovery uses ICMPv6; firewalls must allow required messages.
- Dual stack requires checking DNS and end-to-end paths for both IPv4 and IPv6.
- Source selection uses scope, lifetime, route, and policy; one interface can hold multiple addresses.
- Destination selection controls address-attempt order; Happy Eyeballs can reduce waiting but does not fix route/MTU failures.

## Check your understanding

**Did IPv6 remove broadcast and multicast?** It removed broadcast; multicast remains important.

**Must every IPv6 subnet always be `/64`?** `/64` is common for LANs and SLAAC, but link types have exceptions.

**Does an RA advertising a router prove IPv6 Internet access works?** No. Routes, firewalls, DNS, and upstream connectivity must also work.

## Read next

DHCPv4 and DHCPv6 work alongside SLAAC to configure different parts of a host; next, look at lease and address lifecycles.
