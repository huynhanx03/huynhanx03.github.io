---
title: "Local name resolution and service discovery"
category: "Network"
tags: ["network", "dns", "mdns", "llmnr", "service discovery"]
description: "Follow how an operating system resolves names and discovers services, from hierarchical DNS to mDNS, LLMNR, and DNS64."
sources:
  - title: "Domain Names - Concepts and Facilities (RFC 1034)"
    url: "https://www.rfc-editor.org/rfc/rfc1034.html"
  - title: "Domain Names - Implementation and Specification (RFC 1035)"
    url: "https://www.rfc-editor.org/rfc/rfc1035.html"
  - title: "Link-Local Multicast Name Resolution (LLMNR) (RFC 4795)"
    url: "https://www.rfc-editor.org/rfc/rfc4795.html"
  - title: "Multicast DNS (RFC 6762)"
    url: "https://www.rfc-editor.org/rfc/rfc6762.html"
  - title: "DNS-Based Service Discovery (RFC 6763)"
    url: "https://www.rfc-editor.org/rfc/rfc6763.html"
  - title: "DNS64: DNS Extensions for Network Address Translation from IPv6 Clients to IPv4 Servers (RFC 6147)"
    url: "https://www.rfc-editor.org/rfc/rfc6147.html"
  - title: "IPv6 Addressing of IPv4/IPv6 Translators (RFC 6052)"
    url: "https://www.rfc-editor.org/rfc/rfc6052.html"
updated: 2026-10-28
translationKey: "network/local-name-resolution-and-service-discovery"
---

When you type a printer's name into an application, the computer does not necessarily send a query to public DNS right away. The operating system may check local name configuration and caches, DNS servers for the current network, and then discovery mechanisms on the local link. To diagnose the result, ask **which name the application requested, where the OS looked, and which network scope produced the answer**.

## How does a name pass through the operating system?

Applications usually call the operating system's resolver instead of constructing DNS packets themselves. On Linux, `getent hosts printer` goes through the Name Service Switch (NSS); `/etc/nsswitch.conf` determines the order of sources such as `files`, `resolve`, and `dns`. `/etc/hosts` is a common local source, but the exact order depends on the distribution and its configuration. A successful `getent` lookup therefore does not prove that a DNS server has the record.

If the machine uses `systemd-resolved`, `resolvectl status` shows DNS servers and domains associated with each network link; `resolvectl query printer` follows the sources configured by that service. A VPN can add a DNS server and a private domain so that internal names are sent only through the VPN. This is **split DNS**: the same name may return different answers depending on the query source or connected network. It keeps private names away from public DNS, but a query from another machine may not reproduce the same failure.

`dig printer.example` usually queries DNS directly; it does not follow the entire NSS source order used by an application. Compare `getent` to see the OS lookup path, `resolvectl` to inspect systemd-resolved when present, and `dig @server name type` to check one specific DNS server.

## LLMNR and mDNS

LLMNR sends name questions on the local link, usually over multicast UDP; the standard also defines TCP for some situations. It is useful when hosts have no shared DNS server, but it has no delegation from the DNS root and carries no public-DNS chain of trust. RFC 4795 warns against treating an LLMNR reply as a trustworthy identity.

mDNS uses DNS message formats over IP multicast on the same link. Under RFC 6762, names ending in `.local.` belong to the link-local namespace; IPv4 uses `224.0.0.251`, IPv6 uses `ff02::fb`, and UDP port 5353. A host can answer for its own name without a central authoritative server. When two hosts want the same name, probing and conflict detection can reveal the collision; they do not resolve duplicate names across different links.

DNS Service Discovery (DNS-SD) uses DNS records to find a **service**, not just a host address. For example, a client looking for an IPP printer can ask for a PTR record at `_ipp._tcp.local.`. The answer points to an instance such as `Office Printer._ipp._tcp.local.`; a following SRV query gives the host and port, while TXT carries service-defined properties. The client then looks up A/AAAA for that host. Each step has its own role: PTR enumerates instances, SRV locates the endpoint, TXT describes options, and A/AAAA maps the host to an address.

DNS-SD can run over mDNS on a home network or over unicast DNS in a managed zone. TXT is metadata, not proof that a service or server has been authenticated. A client still needs suitable application-layer authentication when data or credentials matter.

## Choosing the name source

An application may obtain results from unicast DNS, mDNS, LLMNR, a hosts file, or an operating-system mechanism. Lookup order depends on the OS and configuration. If two sources answer the same name, differences in lookup order and trust can produce surprising results. Enterprise networks often disable or restrict multicast mechanisms when they are not needed.

An attacker on the same link can send a forged reply before the real device and trick a client into connecting to the wrong machine. A local-name answer should not establish identity. Use TLS with certificate-name validation or application authentication for sensitive services; limit multicast and disable LLMNR/mDNS where they are not needed under network policy.

## DNS64 on an IPv6-only network

An IPv6-only client may need to reach an IPv4-only server. DNS64 receives an AAAA query; if the domain has only an A record, it can synthesize an AAAA by embedding the IPv4 address in a NAT64 prefix. An IPv6 packet sent to that synthetic address is translated by a NAT64 gateway and forwarded to the IPv4 server. DNS64 helps IPv6 clients reach IPv4 services, but the synthetic address is not an original AAAA published by the domain owner.

DNS64 does not blindly replace every A record with an AAAA record. For an AAAA query, it checks for usable real AAAA data first; if any is available, DNS64 returns the ordinary DNS answer. If it encounters a CNAME or DNAME, it follows the chain to a terminal record; it synthesizes an AAAA only when that result has an A record but no usable AAAA. Synthetic records go in the Answer section; the Additional section is left unchanged, so a client may need another query. The synthetic AAAA's TTL is bounded by the original A record's TTL and the SOA TTL in the negative AAAA answer.

The prefix is not always `/96`. [RFC 6052](https://www.rfc-editor.org/rfc/rfc6052.html) allows `/32`, `/40`, `/48`, `/56`, `/64`, and `/96`; the chosen length must match the DNS64 and NAT64 configuration. The well-known prefix `64:ff9b::/96` is restricted to globally reachable IPv4 addresses; deployments that need to map non-global IPv4 addresses normally use a network-specific prefix. Therefore, do not assume that the last 32 bits of a synthesized AAAA address are the IPv4 address until you know the prefix.

Reverse PTR queries for an IPv6 address inside a DNS64 prefix also need special handling. Depending on the design, DNS64 can answer locally for a site's prefix or synthesize a CNAME to the corresponding IPv4 reverse name; a prefix outside the configured NAT64 set follows ordinary DNS processing. On a multihomed host, a synthesized AAAA address is reachable only through a path with the matching NAT64; using an answer learned on one network through another interface can fail.

DNSSEC and DNS64 must be designed together: a synthesized AAAA record is not an RRset signed by the domain owner. An endpoint that validates the original signatures itself may reject the synthesized answer. If a validating DNS64 resolver's query mode permits synthesis, it must validate the negative AAAA answer before querying for A; only after both the negative answer and A response validate can it synthesize under the applicable rules. For example, when a client requests DNSSEC data with both the DO and CD bits, validating DNS64 does not synthesize; it returns the original data so the client can validate and handle DNS64 itself. Skipping the AAAA check could weaken DNSSEC's purpose. When troubleshooting, check the original AAAA record, original A record, NAT64 prefix, DNS64 behavior, DNSSEC validation behavior, and route through the translator separately.

## DNS is not a load balancer

A domain can have multiple A/AAAA records. A DNS server may rotate their order across answers (round-robin), while some resolvers reorder addresses based on the client network. This can distribute choices, but caches keep answers for their TTL and clients choose which address to try; it does not measure server load, guarantee an even distribution, or reliably find the shortest network path. Health- or load-aware traffic steering needs a load balancer or suitable routing mechanism.

## How this differs from LDAP

DNS distributes known resource records by name. LDAP supports searching entries and attributes with filters in a directory tree. DNS-SD can help locate a service endpoint, while LDAP may store a directory of users or organizational information. They can work together but do not replace each other.

## Check your understanding

**Does finding `printer.local` prove that the correct printer has been authenticated?** No. It only means a device on the link answered through a local-name mechanism.

**Does DNS-SD only find an IP address?** No. It can identify a service type, instance, host, port, and metadata for the client to use when connecting.

**Is mDNS part of root/TLD delegation?** No. It operates on a local link.
