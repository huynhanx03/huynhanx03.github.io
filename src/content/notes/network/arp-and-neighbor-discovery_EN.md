---
title: "ARP and IPv6 Neighbor Discovery"
category: "Network"
tags: ["network", "arp", "ipv6", "neighbor discovery"]
description: "Resolve a next-hop MAC on a LAN, inspect the neighbor cache, and understand the safety limits of ARP and ND."
updated: 2026-10-30
sources:
  - title: "Address Resolution Protocol (RFC 826)"
    url: "https://www.rfc-editor.org/rfc/rfc826.html"
  - title: "IPv4 Address Conflict Detection (RFC 5227)"
    url: "https://www.rfc-editor.org/rfc/rfc5227.html"
  - title: "Neighbor Discovery for IP version 6 (RFC 4861)"
    url: "https://www.rfc-editor.org/rfc/rfc4861.html"
  - title: "Default Router Preferences and More-Specific Routes (RFC 4191)"
    url: "https://www.rfc-editor.org/rfc/rfc4191.html"
  - title: "Mobility Support in IPv6 (RFC 6275)"
    url: "https://www.rfc-editor.org/rfc/rfc6275.html"
  - title: "Neighbor Discovery Proxies (RFC 4389, Experimental)"
    url: "https://www.rfc-editor.org/rfc/rfc4389.html"
  - title: "IPv6 Router Advertisement Flags Option (RFC 5175)"
    url: "https://www.rfc-editor.org/rfc/rfc5175.html"
  - title: "Discovering Provisioning Domain Names and Data (RFC 8801)"
    url: "https://www.rfc-editor.org/rfc/rfc8801.html"
  - title: "Captive-Portal Identification in DHCP and Router Advertisements (RFC 8910)"
    url: "https://www.rfc-editor.org/rfc/rfc8910.html"
  - title: "Discovering PREF64 in Router Advertisements (RFC 8781)"
    url: "https://www.rfc-editor.org/rfc/rfc8781.html"
  - title: "Discovery of Network-designated Resolvers (RFC 9463)"
    url: "https://www.rfc-editor.org/rfc/rfc9463.html"
  - title: "IPv6 over Non-Broadcast Multiple Access (NBMA) Networks (RFC 2491)"
    url: "https://www.rfc-editor.org/rfc/rfc2491.html"
  - title: "Support for Multiple Hash Algorithms in Cryptographically Generated Addresses (CGAs, RFC 4982)"
    url: "https://www.rfc-editor.org/rfc/rfc4982.html"
  - title: "Extensions to IPv6 Neighbor Discovery for Inverse Discovery (RFC 3122)"
    url: "https://www.rfc-editor.org/rfc/rfc3122.html"
  - title: "Security Implications of IPv6 Fragmentation with Neighbor Discovery (RFC 6980)"
    url: "https://www.rfc-editor.org/rfc/rfc6980.html"
  - title: "Implementation Advice for IPv6 Router Advertisement Guard (RFC 7113)"
    url: "https://www.rfc-editor.org/rfc/rfc7113.html"
  - title: "First-Hop Router Selection by Hosts in a Multi-Prefix Network (RFC 8028)"
    url: "https://www.rfc-editor.org/rfc/rfc8028.html"
  - title: "IPv6 Router Advertisement Options for DNS Configuration (RFC 8106)"
    url: "https://www.rfc-editor.org/rfc/rfc8106.html"
  - title: "SEcure Neighbor Discovery (SEND, RFC 3971)"
    url: "https://www.rfc-editor.org/rfc/rfc3971.html"
  - title: "Cryptographically Generated Addresses (CGA, RFC 3972)"
    url: "https://www.rfc-editor.org/rfc/rfc3972.html"
  - title: "Operational Security Considerations for IPv6 Networks (RFC 9099)"
    url: "https://www.rfc-editor.org/rfc/rfc9099.html"
  - title: "Neighbor Discovery Considerations in IPv6 Deployments (RFC 9898)"
    url: "https://www.rfc-editor.org/rfc/rfc9898.html"
  - title: "ICMPv6 Parameters Registry"
    url: "https://www.iana.org/assignments/icmpv6-parameters"
  - title: "SNAC Router Flag in ICMPv6 Router Advertisement Messages (active Internet-Draft)"
    url: "https://datatracker.ietf.org/doc/draft-ietf-6man-snac-router-ra-flag/"
  - title: "CGA Message Type Name Space and CGA SEC Registry"
    url: "https://www.iana.org/assignments/cga-message-types"
  - title: "ip-neighbour(8)"
    url: "https://man7.org/linux/man-pages/man8/ip-neighbour.8.html"
translationKey: "network/arp-and-neighbor-discovery"
---

IP routing chooses a next hop, but Ethernet needs a destination MAC address to send a frame. IPv4 commonly uses ARP to map an on-link IPv4 address to a MAC; IPv6 uses Neighbor Discovery (ND), based on ICMPv6.

## ARP request and reply

If a host does not know the MAC for `192.0.2.1`, it broadcasts an ARP request on the LAN asking who owns that IP. The owner usually sends a unicast reply. The host receiving the request can learn the requester's mapping from it, because the request contains the sender's IP and MAC. [RFC 826](https://www.rfc-editor.org/rfc/rfc826.html) describes updating the mapping before generating a reply. Hosts cache mappings so they do not broadcast for every packet.

For example, `192.0.2.10/24` sends to `192.0.2.20` for the first time. The route says the destination is on-link, so the host broadcasts an ARP request for `.20`'s MAC. The request carries `.10`'s sender IP/MAC, `.20` as the target IP, and an unknown target MAC; every device in the VLAN receives the broadcast. `.20` replies by unicast, then `.10` sends the IP packet with `.20`'s MAC as the Ethernet destination.

If `.10` sends to `198.51.100.20` through gateway `192.0.2.1`, it resolves `.1`'s MAC, not `.20`'s. The packet keeps `198.51.100.20` as its IP destination while the Ethernet destination is the gateway's MAC. If the needed mapping is already in the neighbor cache, no ARP exchange is needed before that packet.

ARP resolves **on-link addresses** for IPv4 on broadcast-capable multi-access networks. When sending outside its subnet, a host resolves the next hop's MAC (usually its gateway), not the remote server's. Point-to-point links such as PPP do not need ARP when both endpoints are already known through link configuration.

## Reading an ARP frame

On untagged Ethernet, EtherType `0x0806` identifies ARP. The payload includes hardware and protocol address types and lengths, an operation code, and sender/target hardware and protocol addresses. For Ethernet/IPv4 these are usually a 6-byte MAC and 4-byte IPv4 address. A request has opcode 1; a reply has opcode 2. The target hardware address in a request is usually zero because the sender is asking for it.

An Ethernet/IPv4 ARP message is 28 bytes: 8 bytes of fixed fields and 20 bytes of addresses. The order is `HTYPE | PTYPE | HLEN | PLEN | OPER | SHA | SPA | THA | TPA`. For example, `HTYPE=1` means Ethernet, `PTYPE=0x0800` means IPv4, `HLEN=6`, `PLEN=4`, `OPER=1` is a request, and `OPER=2` is a reply; SHA/THA are 6 bytes each, while SPA/TPA are 4 bytes each. ARP is not inside the IP packet.

The 28-byte ARP message is not the entire Ethernet frame. An untagged Ethernet MAC header is 14 bytes, and its payload must be at least 46 bytes, so Ethernet adds 18 bytes of padding after ARP. With a 4-byte FCS, the minimum frame is `14 + 28 + 18 + 4 = 64` bytes. Padding only reaches the frame's minimum size; it is not ARP data. The 64-byte count excludes the preamble, start-frame delimiter, and inter-frame gap.

An ARP request usually goes to Ethernet broadcast `ff:ff:ff:ff:ff:ff` in its broadcast domain. Every device in the VLAN can receive it, including a host not running IPv4; a host that does not process ARP ignores the payload. A normal reply is unicast to the requester's MAC. A switch forwards the broadcast within the VLAN; a router does not forward Ethernet broadcasts into another VLAN. ARP does not find MAC addresses across the Internet.

In a packet capture, inspect both destination addresses: an IP packet may target a remote server while the Ethernet destination is the gateway's MAC. For an on-link server, the host usually needs an ARP reply or a valid cached mapping before sending the first IP packet. For an off-subnet IP, it ARPs for the default gateway, not the final Internet host.

## Neighbor Discovery in IPv6

IPv6 ND is a group of ICMPv6 functions, not merely a replacement for ARP. It resolves on-link addresses, discovers routers, advertises prefixes and configuration, detects duplicate addresses, checks neighbor reachability, and sends Redirects in some cases.

A Redirect can point a host to a better next hop or indicate that an address is actually on-link. The [ICMP errors and rate limiting note](/en/notes/network/icmp-errors-and-rate-limits/) explains its Target/Destination fields, when a router may send one, and how a host validates it.

### Neighbor Solicitation and Advertisement

Both messages have a fixed 24-byte part followed by any options. **NS type 135** contains the target address being queried; **NA type 136** contains the address of the node being answered. Each fixed part has Type, Code, Checksum, four bytes of Reserved/flags, and a 16-byte IPv6 address. Code is zero; Reserved bits must be handled as specified by the RFC.

| NS/NA purpose | IPv6 destination | What to inspect |
| --- | --- | --- |
| Find a MAC when the on-link IPv6 address is known | The solicited-node multicast group derived from the target's low-order 24 bits | The NS has a Target Address. On a link-layer network, a multicast NS must include the Source Link-Layer Address option, except DAD uses source `::`. A normal reply is unicast to the requester and has a Target Link-Layer Address option. |
| Check reachability of a known neighbor | The neighbor's unicast address | A unicast NS is a probe; the NA's Solicited flag identifies a reply to a solicitation and helps confirm the two-way path. |
| Announce a changed mapping without a preceding solicitation | Usually All Nodes multicast | Do not automatically treat the NA as evidence that the neighbor is reachable; learning a mapping and confirming the path are separate. |

Read the three NA flags separately: **Router (R)** says whether the sender is acting as a router; **Solicited (S)** distinguishes a reply to a solicitation; **Override (O)** determines whether the new information replaces an existing cache mapping. These answer different questions: does the sender forward packets, was the message requested, and should the mapping be overwritten?

For an ordinary unicast NA replying to an NS, `S=1` and usually `O=1`; O should be zero when the target is anycast, the NA is a proxy reply, or no Target Link-Layer Address option is present. If an NS uses source `::` during DAD, the NA must go to All Nodes and use `S=0`, because there is no source address for a unicast reply. These cases show why a flag should not be read without considering the NS/NA type and destination address.

#### Reading an NS → NA trace

Suppose host A needs to send an IPv6 packet to host B on the same link. The `ff02::1:ff00:b` address below is B's solicited-node group. These addresses and MACs are illustrative, not a verbatim capture.

| Step | IPv6 source → destination | ICMPv6 and interpretation |
| --- | --- | --- |
| 1 | `fe80::a` → `ff02::1:ff00:b` | NS type 135, Target=`fe80::b`, Source Link-Layer Address=`02:00:00:00:00:0a`, Hop Limit 255. A asks which node owns B's address. |
| 2 | `fe80::b` → `fe80::a` | NA type 136, Target=`fe80::b`, Target Link-Layer Address=`02:00:00:00:00:0b`, S=1, O=1, R=0, Hop Limit 255. B replies directly to A; R=0 means B does not claim to be a router. |
| 3 | `fe80::a` → `fe80::b` | Once A knows B's MAC, it can send unicast data, such as an ICMPv6 Echo Request. |

On Ethernet, the IPv6 multicast destination in step 1 maps to MAC `33:33:ff:00:00:0b`; the frame is not Ethernet broadcast. NS and NA still use Hop Limit 255 like every ND message.

NS/NA also help detect whether the path to a neighbor is still working. Neighbor Unreachability Detection (NUD) tracks the **path from this node to the neighbor**; it is not a ping of the whole network and only needs to run for neighbors to which the node sends unicast traffic.

| State | Meaning and next action |
| --- | --- |
| `INCOMPLETE` | The node is resolving the link-layer address with NS but has not received a matching NA. If retries are exhausted, the entry is deleted. |
| `REACHABLE` | There is recent positive confirmation. An NA responding to a solicitation with Solicited=1 or positive evidence from a higher layer can confirm the path. |
| `STALE` | The mapping is known, but reachability confirmation is old. No probe is sent yet; when a packet needs to be sent, the system uses the mapping and moves to `DELAY`. |
| `DELAY` | A packet has been sent, and the system waits briefly for evidence from a higher layer. If none arrives, it moves to `PROBE`. |
| `PROBE` | The system sends unicast NS messages to check the neighbor. A solicited NA or positive evidence confirms the entry; if retries expire, the entry is removed so the system can choose another next hop or report an error. |

An unsolicited NA can update a mapping, but by itself it only proves the message traveled from its sender to us; it does not prove that a packet in the reverse direction reached the sender. Therefore, a mapping learned from an advertisement does not mean the entry is `REACHABLE`. RFC 4861 reference values are `DELAY_FIRST_PROBE_TIME = 5` seconds, a default `RetransTimer` of `1000` ms, and `MAX_UNICAST_SOLICIT = 3` probes. These are algorithm constants/defaults in the RFC, not a promise that every operating system always uses exactly these values; an RA and node configuration can provide different timers.

### Router Advertisement and IPv6 addresses

A host sends a **Router Solicitation (RS, type 133)** to All Routers `ff02::2` to ask routers on the link to advertise sooner. The fixed RS portion is 8 bytes; on Ethernet, an RS from a link-local source includes a Source Link-Layer Address option, while an RS from source `::` (for example, during initialization) omits it. A router sends **Router Advertisements (RA, type 134)** periodically to All Nodes `ff02::1`, or may unicast a reply to the host that sent an RS. An RA has a link-local source. RS and RA are ICMPv6 ND messages, so their IPv6 Hop Limit must be 255; receivers check it to ensure the message was not forwarded from another link.

The RA's fixed part is 16 bytes before any options. Each field answers a separate operational question; together they are not a single “IPv6 configuration”:

| RA field | How to read it |
| --- | --- |
| `Current Hop Limit` | The default Hop Limit hosts should use for outgoing IPv6 packets. Zero means the router does not specify this value. |
| `M` / `O` | `M=1`: addresses are managed through stateful configuration such as DHCPv6. `O=1`: other configuration information is available through DHCPv6. Neither flag turns off SLAAC; Prefix Information's `A` flag is separate. |
| `H` | The router is willing to act as a Mobile IPv6 Home Agent; this is a mobility signal, not the usual way to choose a default router. See the [Mobile IP note](/en/notes/network/mobile-ip-home-and-care-of-address/). |
| `Prf` | Default-router preference: `01` high, `00` medium (default), `11` low, `10` reserved. These are three preference levels, not routing metrics; RFC 4191 also defines a Route Information option for more-specific routes. |
| `P` | A flag for the ND Proxy mechanism in RFC 4389, an Experimental RFC; do not mistake it for a common, default IPv6 proxy feature. |
| `Router Lifetime` | How long, in seconds, the node may be used as a default router. Zero removes this router from the default-router role but does not invalidate Prefix Information, MTU, or other options in the same RA. |
| `Reachable Time` | The base time, in milliseconds, NUD uses after reachability has been confirmed. Zero means the router does not specify it; it does not mean “the neighbor is always reachable.” |
| `Retrans Timer` | The interval, in milliseconds, between retransmitted NS messages in address resolution/NUD. Zero means the router does not specify it. |

An RA can also carry **Prefix Information**, MTU, Route Information, and DNS options. In Prefix Information, **L** says the prefix can be used to determine whether a destination is on-link; **A** permits SLAAC. Three lifetimes are often conflated: when the **preferred lifetime** expires, the address becomes deprecated and is no longer preferred for new connections; when the **valid lifetime** expires, the address is no longer valid; the **router lifetime** only determines whether the router can be used as a default next hop.

Read these fields together to avoid over-interpreting them: `M/O` concern DHCPv6; `A` and `L` belong to Prefix Information; router lifetime is independent. Route Information can advertise a more-specific route, but routers do not send their entire routing tables to hosts. DNS commonly arrives through RDNSS/DNSSL in an RA or through DHCPv6. Host policy still determines how configuration sources are combined.

**Worked RA example:** router `fe80::1` sends an RA to `ff02::1` with Router Lifetime `1800 s`; a Prefix Information option advertises `2001:db8:1::/64`, `L=1`, `A=1`, Preferred Lifetime `3600 s`, and Valid Lifetime `7200 s`. The host may use the router as a default for 30 minutes; it may use the prefix for on-link determination and SLAAC; and an address created from the prefix is preferred for up to one hour, then may remain usable but deprecated for up to another hour. A later RA can change the host's configuration according to its contents and local policy. Router Lifetime does not shorten the address's Valid Lifetime.

IPv6 does not assume every address with a matching prefix is on-link. A host needs evidence such as RA Prefix Information, configuration, or an appropriate Redirect. This matters when debugging “same subnet” assumptions borrowed from IPv4.

### Reading options inside ND messages

An option's `Type` is a **code inside the message**, not the ICMPv6 Type at the start of the packet. For example, an RA has ICMPv6 Type `134` but may contain option Type `1` (the router's link-layer address), Type `3` (Prefix Information), and Type `5` (MTU). A message may contain multiple options, including more than one of the same type, such as several prefixes.

Every ND option starts with two bytes, `Option Type | Length`. `Length` counts 8-byte units, including those first two bytes: a value of `1` means an 8-byte option, which fits a 6-byte Ethernet MAC in a Type 1/2 option. A value of `0` is invalid, and a receiver must discard the entire ND message if an option has zero length; this prevents a parser from looping forever while reading options. The 8-bit field can encode up to 255 units (2040 bytes), though packet size and link MTU still constrain the option in practice. Unknown option types, and known options that do not apply to the message, are ignored under RFC 4861; options required for a message type must still be present.

| Option Type | Purpose when reading a packet | Usage notes |
| ---: | --- | --- |
| `1` / `2` | Source / Target Link-Layer Address: the link-layer address of the sender or target. | Type 1 commonly appears in RS, NS, and RA; Type 2 in NA and Redirect. For Ethernet, `Length=1`. |
| `3` | Prefix Information: prefix, Prefix Length, `L/A` flags, and valid/preferred lifetimes. | `L=0` does not mean the prefix is definitely off-link; `A` and `L` are independent. Mobile IPv6 adds an `R` flag: when set, the Prefix field contains the router's global address rather than only a prefix. See the [SLAAC/DHCPv6 note](/en/notes/network/dhcpv6-slaac-and-address-lifecycle/) and [Mobile IP](/en/notes/network/mobile-ip-home-and-care-of-address/). |
| `4` | Redirected Header: part of the IPv6 packet that caused the router to send a Redirect. | Used only in Redirect; the quoted portion is limited so the message does not exceed the IPv6 minimum MTU. The [ICMP errors and rate limiting note](/en/notes/network/icmp-errors-and-rate-limits/) explains how to use it. |
| `5` | A 32-bit recommended MTU for the link. | Usually appears in an RA when link MTU needs to be advertised; hosts on the same link should use an accepted consistent value. |
| `6` | NBMA Shortcut Limit. | Specialized for NBMA networks, not an option to expect in an ordinary Ethernet trace. |
| `7` / `8` | Advertisement Interval and Home Agent Information. | Mobile IPv6 options: the interval helps a node detect link changes; Home Agent carries preference/lifetime and applies only to a router setting the `H` flag. |
| `9` / `10` | Source / Target Address Lists for Inverse ND. | Associate a known link-layer address with one or more IPv6 addresses; not part of ordinary Ethernet neighbor resolution. |
| `11`–`16` | CGA, RSA Signature, Timestamp, Nonce, Trust Anchor, and Certificate. | SEND options. The SEND section below explains what each proves and what it does not prove. |
| `17`, `19`, `20`, `27`, `28` | Address/prefix, link-layer address, NA acknowledgment, and handover key. | Fast Mobile IPv6 signaling options; see the [Mobile IP note](/en/notes/network/mobile-ip-home-and-care-of-address/). Do not confuse them with everyday NS/NA resolution. |
| `21` | PvD ID: identifies a *Provisioning Domain* (RFC 8801). | Helps a host distinguish configuration belonging to different network paths instead of accidentally mixing gateways/DNS; PvD-aware hosts can retrieve more data over HTTPS. |
| `24` | Route Information: an off-link prefix, router preference, and route lifetime. | Can select a route more specific than the default; distinct from `Prf` in the RA header, which ranks default routers. |
| `25` / `31` | Recursive DNS Server (RDNSS) and DNS Search List (DNSSL). | An RA can distribute DNS server addresses and search suffixes with a lifetime; see the [SLAAC/DHCPv6 note](/en/notes/network/dhcpv6-slaac-and-address-lifecycle/). |
| `26` | RA Flags Extension, also called the Expanded Flags Option. | Adds room for RA flags; it is a separate option, not an extension of M/O/H/Prf/P in the base header. |
| `37` | Captive Portal: a URI for the captive-portal API (RFC 8910). | Tells a host that the network may require sign-in or acceptance of terms and where to check its status; it does not perform sign-in or authenticate the router. |
| `38` | PREF64: advertises the NAT64 prefix to IPv6 hosts (RFC 8781). | Helps a host learn the prefix for synthesizing IPv6 addresses for IPv4 servers, including client-side DNS64 use; the option does not create a NAT64 translator or a default route. |
| `144` | Encrypted DNS / DNR: discovery data for an encrypted DNS resolver (RFC 9463). | Can carry an Authentication Domain Name (ADN), IP addresses, and service parameters for DoT/DoH/DoQ. The host must still validate the resolver name and certificate; the RA option does not authenticate the RA itself. |
| `253` / `254` | The two RFC 3692 experimental values. | Do not use them in production without an explicit experiment agreement. |

#### Where does the RA Flags Extension add flags?

The fixed RA header reserves 8 flag bits, including `M`, `O`, `H`, `Prf`, and `P`. The **Expanded Flags Option (EFO, ND option Type 26)** is a separate option inside the RA; it does not extend the header or change the meaning of existing bits. RFC 5175 provides 48 additional bits for flags standardized later, numbered 8–55.

With `Length=1`, the option is exactly 8 bytes: 1 byte for Type, 1 for Length, and 6 bytes for the 48 flags. Length still counts 8-byte units, as it does for other ND options. A router sends EFO only in an RA, at most once, before any option whose meaning depends on that flag, omits it when no flags are set, and zeros unused bits. A receiver ignores EFO outside an RA or when Length is zero; if several EFOs appear, it processes only the first. It must also ignore unrecognized flag bits and use Length to skip extension data it does not understand.

When decoding a capture, first identify Type `26` and Length, then interpret flag positions using the [current IANA registry](https://www.iana.org/assignments/icmpv6-parameters); do not infer a meaning merely from a bit's position. The registry can change, and the presence of EFO does not mean every host on the link understands the flag. EFO does not authenticate a router either: RAs retain Neighbor Discovery's trust boundary, and RFC 5175 notes that optional bits can be misused as a covert channel.

The option table in *TCP/IP Illustrated* is a snapshot of the registry when the book was published, not today's complete list. IANA has registered more options since then, so look up the [current ICMPv6 ND Options registry](https://www.iana.org/assignments/icmpv6-parameters) and the option's RFC when decoding a new Type. A Type appearing in the registry also does not mean every system implements it.

Several modern options solve different problems even though they arrive in RAs. A **PvD ID** groups configuration by network path; **Captive Portal** points to a portal-status API; **PREF64** tells a host the NAT64 prefix; and **DNR** helps discover an encrypted DNS resolver. They should not all be read as “RA address configuration”: they help keep multihoming configuration separate, detect network requirements, reach IPv4 services from IPv6, and establish encrypted DNS, respectively.

#### The SNAC Router S flag: the registry and draft do not yet agree

As of 2026-10-30, the [IANA registry](https://www.iana.org/assignments/icmpv6-parameters) lists `S — SNAC Router Flag` at RA flag bit 6 and points to [draft-ietf-6man-snac-router-ra-flag-08](https://datatracker.ietf.org/doc/draft-ietf-6man-snac-router-ra-flag/). The draft's purpose is to distinguish configuration advertised by a **SNAC router** (*Stub Network Auto-Configuring router*) from configuration advertised by a transit router. However, the IETF status page still places the document in the RFC publication queue, while the current `-08` text says the bit position is TBD in the RA Flags Extension. The registry and draft text therefore do not yet give a consistent wire-format description. When reading a packet or implementing the flag, check the final RFC or latest document version; do not infer the bit position from the name `S` alone. This flag is not router authentication.

### Duplicate Address Detection

Before using a new unicast address, a host usually performs **Duplicate Address Detection (DAD)**: it sends an NS from the unspecified source address to ask whether anyone already uses the target. If a conflict is detected, the candidate is not used normally. Because the source is unspecified, this NS does not include the Source Link-Layer Address option used by ordinary solicitations. DAD is not identity authentication; its result depends on whether messages reach other hosts.

### Safety limits

ND messages use IPv6 Hop Limit 255. Receivers check it to reject messages forwarded from another link, since routers decrement Hop Limit. This does not authenticate devices on the same link: a rogue RA or NA can still advertise an incorrect router or mapping. RFC 6980 forbids sending NS/NA/RS/RA/Redirect and CPS messages with a Fragment header. CPA has separate handling: senders SHOULD NOT fragment it, while receivers SHOULD normally process a fragmented CPA. SEND therefore splits certificates across CPAs and should use key/certificate configurations that keep each CPA within the MTU.

In a centrally managed network, **RA Guard** on a switch can allow RAs only from designated router ports. Check that the device correctly parses IPv6 extension-header chains; some implementations have been evaded with header chains they did not understand. Guard does not replace segmentation, neighbor-change monitoring, or application authentication.

#### SEND: distinguish the address, signature, and authorization

SEND (*SEcure Neighbor Discovery*, RFC 3971) adds public-key signatures, address checks, and an authorization mechanism to Neighbor Discovery. Keep three questions separate: is the source address bound to this key; was this message signed by that key and is it fresh; is this router allowed to advertise what appears in the RA? The first answer does not establish the other two.

| Evidence | What does SEND check? | What does that not prove? |
| --- | --- | --- |
| **CGA** (*Cryptographically Generated Address*) | The IPv6 address's Interface Identifier is generated from a public key together with the prefix and CGA parameters. The receiver recomputes the hash to check whether the address matches the supplied public key. | It does not prove that the sender currently holds the private key or that the router may advertise a particular prefix. |
| **RSA Signature option** | The signature covers the IPv6 source and destination addresses, the ICMPv6 header, the ND message, and options that precede it. It proves control of the corresponding private key and that the signed contents were not changed. | A valid signature alone does not grant permission to act as a default router or advertise a prefix. |
| **Timestamp and Nonce** | A timestamp helps detect replayed unsolicited advertisements or Redirects; a nonce ties a reply to a recent solicitation. | They do not replace signature or authorization checks. |
| **Trust anchor and certificate path** | When policy requires it, the receiver validates the certificate path to a configured trust anchor and checks which prefixes the router is authorized to advertise. | A path that does not reach an accepted trust anchor grants the router no authority. |

For example, a host receives an RA signed correctly by router R. The CGA binds the source address to R's key, and the signature confirms that R signed this RA. But if R's certificate authorizes only `2001:db8:10::/48` while the RA advertises `2001:db8:50::/64`, that prefix is outside the authorization. If the host's policy requires router-certificate validation, it must not treat this RA as authenticated. If the configuration requires only CGA, the result is narrower and does not prove prefix authorization.

#### How does a host retrieve a certificate path with CPS/CPA?

SEND keeps certificate transfer separate from Router Advertisements because certificates can make a message large. If a host receives an RA but lacks the router's certificate or a usable path to a trust anchor in its cache, it can send a **Certification Path Solicitation (CPS, ICMPv6 Type 148)**. Before selecting a default router, the host sends CPS to All Routers; afterward, it sends the request to the selected router. CPS uses a random, nonzero Identifier to match a reply to the request and includes Trust Anchor options to state which anchors the host accepts. Component 65535 requests the whole path; another value can request one missing component.

The router replies with a **Certification Path Advertisement (CPA, ICMPv6 Type 149)**. A solicited CPA carries the same Identifier; its Component field marks the certificate being sent, while All Components gives the path's component count; the book counts the trust anchor even though its certificate is not sent because it is already configured. Each certificate has its own Certificate option. As described in the book, components are sent one at a time from the trust-anchor side toward the router's certificate; the trust anchor itself need not be sent because the host already has it configured. Splitting the path across smaller CPAs helps avoid fragmenting one large certificate message. If a certificate still makes a CPA exceed the MTU, RFC 6980 says senders SHOULD NOT fragment CPA; a receiver SHOULD normally process a fragmented CPA under this message's specific exception.

The exchange can be read as follows:

- **Host → router:** CPS Type 148, Identifier 0x41B2, request all components, and identify an accepted trust anchor.
- **Router → host:** one or more CPA Type 149 messages with Identifier 0x41B2; each carries the relevant certificate component.
- **Host:** assemble and verify certificates starting from the trusted anchor, then check whether the router's certificate permits the prefix in the RA. Receiving a certificate does not mean it is valid or that the router is authorized.

A router may also send an unsolicited CPA to All Nodes; its Identifier is zero, so a host does not mistake it for the response to a particular CPS. CPS/CPA discover and transfer a certificate path; deciding whether to trust an RA still requires signature, path, prefix-scope, validity/revocation, and host-policy checks.

#### Reading the six SEND option layouts

Each option still begins with a Type and a Length measured in 8-octet units. The six SEND options share that framing but carry different evidence:

| Type | Notable fields | How to read it in a packet |
| ---: | --- | --- |
| `11` CGA | Pad Length, Reserved, CGA Parameters, and padding. | Parameters contain the public key and data needed to verify the CGA. If the same message has an RSA Signature option, this public key must match that signature's Key Hash; otherwise the message is discarded. |
| `12` RSA Signature | 16-bit Reserved, 128-bit Key Hash, variable-length signature, and padding. | Under RFC 3971, Key Hash is the most significant 128 bits of SHA-1(public key). The signature covers a 128-bit SEND CGA Message Type tag, inferred by the verifier from ICMPv6 Type and not transmitted as an option, IPv6 source/destination, ICMPv6 Type/Code/Checksum, the fixed ND portion, and every option before the RSA Signature. A receiver ignores options after the first signature, both for signature verification and ND processing, so the signature is normally last. |
| `13` Timestamp | 48-bit Reserved and a 64-bit Timestamp; Length is always two 8-octet units. | It counts seconds since the Unix epoch in fixed-point form: the first 48 bits are whole seconds and the final 16 bits are fractions in steps of 1/65536 second. It helps detect replayed advertisements or Redirects. |
| `14` Nonce | A random value chosen in a solicitation. | It is at least 6 bytes long; padding makes the whole option a multiple of 8 octets. A solicited advertisement copies the Nonce so the host can recognize a reply to its recent solicitation. |
| `15` Trust Anchor | Name Type, Pad Length, a name, and padding. | Name Type `1` carries a DER-encoded X.501 Name; `2` carries an FQDN in DNS wire format. It identifies an accepted trust anchor when requesting or advertising a certificate path. |
| `16` Certificate | Cert Type, Reserved, a certificate, and padding. | RFC 3971 defines Cert Type `1` as X.509v3. In a CPA, each Certificate option carries one certificate; the receiver must still validate it rather than trust it merely because it arrived on the link. |

Reserved fields are sent as zero where the RFC requires and ignored by the receiver. Padding aligns an option to an 8-octet boundary; apply the zero-padding rule only where the RFC explicitly specifies it, rather than assuming every option has the same rule. A Timestamp helps resist replay when there is no request/response pair; a Nonce binds a reply to a particular request. Neither replaces certificate-path and router-authorization checks.

#### How is a CGA generated and verified?

CGA Parameters give a receiver enough data to recompute the binding between an address and a public key. The structure is concatenated in this order:

| Component | Size | Role |
| --- | --- | --- |
| Modifier | 128 bits | Tried while generating Hash2; its randomness also makes addresses from the same key harder to link. |
| Subnet Prefix | 64 bits | The IPv6 address prefix. |
| Collision Count | 8 bits | Starts at 0 and increases only if DAD detects a duplicate. RFC 3972 accepts 0, 1, or 2. |
| Public Key | Variable | The address owner's DER-encoded ASN.1 SubjectPublicKeyInfo. |
| Extension Fields | Optional | May extend the data included in the hashes; the original RFC 3972 defines no specific extension. |

The two hashes serve different purposes:

- **Hash1** = the leftmost 64 bits of SHA-1 over the complete CGA Parameters. The receiver compares it with the Interface Identifier (IID), ignoring bits 0–2 for Sec and bits 6–7 for u/g. The generator writes Sec into the IID's first three bits and sets u/g to zero.
- **Hash2** = the leftmost 112 bits of SHA-1 over the same structure, but with Subnet Prefix and Collision Count set to zero — equivalently Modifier, 9 zero octets, public key, and extensions. Its first 16 × Sec bits must all be zero.

To **generate** an address, a node chooses a random Modifier and computes Hash2. If the Sec condition fails, it increments the Modifier and tries again; then it computes Hash1, forms the IID, and runs DAD. If the address is already in use, Collision Count increases and Hash1 is recomputed; the process stops after three collisions. A larger Sec makes a successful Hash2 trial less likely, so generation cost grows by about 2^(16 × Sec). When Sec=0, the Hash2 search can be skipped.

To **verify** an address, the receiver checks that the Parameters prefix matches the first 64 address bits, that Collision Count is valid, that Hash1 matches the IID after ignoring exactly those five bits, and that Hash2 passes. Success binds the public key in Parameters to the address under the CGA rule; this step alone does not prove that the sender holds the private key. SEND separately verifies the RSA Signature to prove that the key signed the message.

The CGA `Sec` field is 3 bits and can encode `0`–`7`, but the current registry assigns only `000`, `001`, and `010`, corresponding to 0, 16, and 32 leading zero bits in `Hash2`. Still, RFC 3972 requires verifiers to process all values 0–7; an unassigned IANA value is not automatically unverifiable. For a value above 0, the generator changes the `modifier` and recomputes `Hash2` until its first `16 × Sec` bits are zero; generation cost grows by approximately `2^(16 × Sec)`. This makes it harder to construct a different key that still matches a victim's Interface Identifier. The tradeoff is more work when creating an address; checking an existing CGA is much cheaper. The key-to-address binding can be checked without a CA, but that does not authorize a router.

The original RFC 3971/3972 design uses RSASSA-PKCS1-v1_5 with SHA-1 for signatures and SHA-1 for CGA generation and verification. This accurately describes those specifications; it is not a recommendation for choosing algorithms in a new security design. SEND also does not encrypt ND, protect statically configured or fixed-identifier addresses such as EUI-64, or make an untrusted link secure. RFC 9099 reports limited support across deployed devices; RFC 9898 (November 2025) reports no SEND deployments. Verify support and policy on actual devices instead of assuming SEND is protecting RAs.

ICMPv6 is more than ping. Blocking all ICMPv6 can break neighbor discovery or Path MTU Discovery. IPv6 firewalls need to permit messages required by policy.


### Inverse Neighbor Discovery

Neighbor Discovery has a less common variant called **Inverse Neighbor Discovery (IND)**. In the usual case, a node knows the next hop's IP address and looks up its MAC address. With IND, the node already knows the link-layer address of a directly connected peer and needs its IPv6 address. RFC 3122 defines solicitation type `141` and advertisement type `142`, originally for Frame Relay and networks with similar behavior. This is not the ordinary neighbor-resolution exchange on Ethernet.

## Cache and inspection

On Linux, `ip neigh` displays the neighbor table: the ARP table for IPv4 and neighbor mappings for IPv6. States include REACHABLE, STALE, DELAY, and FAILED; a state does not mean a MAC is certainly online at every instant. Caching reduces broadcasts, but an entry may need checking when used. See [`ip-neighbour(8)`](https://man7.org/linux/man-pages/man8/ip-neighbour.8.html) for the commands and states exposed by the kernel.

If an on-link destination does not answer ARP, its neighbor entry can move from INCOMPLETE to FAILED after retries; retry timing and error reporting depend on Linux configuration. Use `ip -s neigh show dev eth0` to inspect entries and counters, or `ip monitor neigh` to watch changes over time.

An ARP cache is **soft state**: dynamic mappings expire or are refreshed so the system can adapt to NIC, topology, or address changes. Caching reduces latency and broadcasts; stale or poisoned mappings can send frames to the wrong place.

## Security limits

ARP does not authenticate mappings in common deployments; a malicious LAN host can forge replies (ARP spoofing). ND also needs environment-specific protection because this link-local mechanism does not authenticate every peer. Switch controls, network segmentation, and end-to-end authentication address different risks.

## Summary

- ARP and ND resolve an IP next hop to a link-layer address.
- For an off-subnet destination, a host looks up the gateway's MAC.
- IPv6 ND also handles router discovery, SLAAC, DAD, reachability, and redirects using ICMPv6.
- NS/NA (types 135/136) resolve neighbors; RS/RA (types 133/134) discover routers and advertise link information. Their fixed portions are 24 bytes for NS/NA, 8 for RS, and 16 for RA, before options.
- RA separates DHCPv6 flags, Home Agent, router preference, on-link/SLAAC prefixes, NUD timers, and default-router lifetime; one lifetime does not invalidate other options.
- Each ND option has its own Type and an 8-byte-unit Length; a zero Length makes the receiver discard the message. An option in the registry is not necessarily supported by every host or router.
- The neighbor cache has states and lifetimes; inspect it with Linux `ip neigh`.
- Hop Limit 255 keeps ND on-link but does not authenticate peers on that link.
- SEND separates address-to-key binding, signature/freshness, and router authorization; CPS/CPA (types 148/149) retrieve a certificate path, which the host must still validate against its trust anchor and policy.

## Check your understanding

**Does a host ARP for an Internet server's MAC?** Usually it ARPs for the gateway if the server is off-subnet.

**Can blocking ICMPv6 break IPv6 even when TCP is allowed?** Yes. Neighbor discovery and Path MTU Discovery need relevant ICMPv6 messages.

**Does STALE mean the mapping is definitely wrong?** No. It may need confirmation when used.

**Does RA prefix A=1 mean an address is on-link?** No. A permits SLAAC; the separate L flag indicates on-link determination.

**A host receives an unsolicited NA with a new MAC. Is the entry definitely `REACHABLE`?** No. The message may update the mapping, but suitable reachability evidence is still needed to confirm the path in both directions.

**If an RA has `Router Lifetime = 0`, are its prefix and MTU options discarded too?** No. The sender must not be selected as a default router; other options are processed independently.

**Does an RS from source `::` include a Source Link-Layer Address option?** No. That option is omitted when the source is unspecified; the RA reply cannot be unicast to an unknown source either.

**How many extension flag bits does EFO with `Type=26, Length=1` carry, and how long is the option?** It carries 48 flag bits in 8 bytes total; Length includes the Type and Length bytes.

**Does EFO prove that an RA came from a trusted router?** No. It carries additional flags; authentication and advertisement authority require separate mechanisms, configuration, and policy.

**Does an RA advertising PREF64 Type `38` create a path to IPv4 by itself?** No. It tells a host the NAT64 prefix; the translator, routing, and address-synthesis behavior must be configured and supported separately.

**Has Captive Portal Type `37` signed a user in?** No. It supplies an API URI for the host to check status; sign-in and access authorization are separate steps.

**Does DNR Type `144` make a resolver trustworthy just because the router advertised it?** No. The host must validate the encrypted DNS connection using the Authentication Domain Name and certificate; the RA itself is still unauthenticated by this option.

**Can you take the exact `S` flag bit from draft `-08`?** Not safely yet. IANA lists bit 6, but the draft text still says TBD and is awaiting RFC publication; use the final standard or latest document revision.

**An RA with ICMPv6 Type `134` contains which Prefix Information Type?** Type `3`; the option Type is inside the message and does not replace the packet's ICMPv6 Type.

**How are ND options with Length `0` or an unknown Type handled?** Length `0` makes the receiver discard the whole ND message; an unrecognized option Type is ignored under RFC 4861.

**How long does NUD wait before probing a STALE neighbor?** RFC 4861's default `DELAY` interval is 5 seconds; unicast probing then begins, with a default Retrans Timer of 1,000 ms and up to 3 unicast solicitations under the RFC constant. Actual configuration may differ.

**Do RA flags A=1 and M=1 mean the host must stop using SLAAC?** No. M indicates DHCPv6 may provide an address; A in Prefix Information still controls whether the prefix can be used for SLAAC. Host policy can also affect the choice.

**Does Hop Limit 255 protect ND from a malicious host on the same LAN?** No. It rejects ND forwarded from another link, but same-link devices still need controls.

**Does a valid RA signature prove that the router may advertise every prefix in it?** No. The signature proves that the key signed the contents; prefix authorization requires a certificate path to a trust anchor when policy requires that check.

**Which SEND exchange retrieves a path to a trust anchor when the host lacks the router's certificate?** The host sends CPS Type 148 with a nonzero Identifier and a Trust Anchor option; the router returns CPA Type 149 with certificate components. The host must validate the path before using it to decide whether the RA is authorized.

**Do Hash1 and Hash2 do the same job?** No. Hash1 binds the IID to the public key and prefix; Hash2 enforces the Sec work factor. A SEND signature separately proves that the message was signed with the private key.

## Read next

The network layer also needs a route table and default gateway to choose the next hop.
