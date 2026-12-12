---
title: "NAT64 and DNS64: Connecting IPv6 to IPv4 Services"
category: "Network"
tags: ["network", "ipv6", "ipv4", "nat64", "dns64", "translation"]
description: "Trace a connection from DNS lookup through NAT64; understand embedded addresses, header translation, ICMP, DNSSEC, and transition limits."
updated: 2026-10-28
sources:
  - title: "RFC 6052 — IPv6 Addressing of IPv4/IPv6 Translators"
    url: "https://www.rfc-editor.org/rfc/rfc6052.html"
  - title: "RFC 6146 — Stateful NAT64"
    url: "https://www.rfc-editor.org/rfc/rfc6146.html"
  - title: "RFC 6147 — DNS64"
    url: "https://www.rfc-editor.org/rfc/rfc6147.html"
  - title: "RFC 7915 — IP/ICMP Translation Algorithm"
    url: "https://www.rfc-editor.org/rfc/rfc7915.html"
  - title: "RFC 1191 — Path MTU Discovery"
    url: "https://www.rfc-editor.org/rfc/rfc1191.html"
  - title: "RFC 6877 — 464XLAT"
    url: "https://www.rfc-editor.org/rfc/rfc6877.html"
  - title: "RFC 6333 — Dual-Stack Lite"
    url: "https://www.rfc-editor.org/rfc/rfc6333.html"
  - title: "RFC 7050 — Discovery of the IPv6 Prefix Used for IPv6 Address Synthesis"
    url: "https://www.rfc-editor.org/rfc/rfc7050.html"
translationKey: "network/nat64-dns64-translation"
---

Consider an access network that gives a client only IPv6 while the service it needs is available only over IPv4. The client cannot send an IPv4 packet across an IPv6-only path. DNS64 and NAT64 work together to solve two different parts of the problem: DNS64 gives the application an IPv6 address for the IPv4 server, and NAT64 translates packets as they cross between the two networks.

The two “64” names do not describe one protocol. DNS64 handles DNS answers. NAT64 handles IP packets and keeps flow state. For the path to work, DNS64 and NAT64 must agree on the prefix used to represent IPv4 addresses, and routes for that prefix must lead packets to the correct translator.

## DNS64 finds an address; NAT64 moves packets

When an application asks for an `AAAA` record, a DNS64 resolver first looks for a real IPv6 answer. If the name has no `AAAA` record but has an `A` record, DNS64 creates a synthetic `AAAA` by embedding the IPv4 address under a configured IPv6 prefix. The application receives an IPv6 address and opens a connection in the usual way; it does not necessarily know that the destination represents IPv4.

A packet sent to an address under that prefix is routed to NAT64. The translator recognizes the prefix, extracts the embedded IPv4 destination, and creates a new IPv4 packet. In the return direction, NAT64 uses the state it created to deliver the response to the correct IPv6 client and constructs an IPv6 source address representing the IPv4 server.

`Pref64::/n` is a generic name for the translation prefix. DNS64 and NAT64 must use the same prefix and address-embedding rule. If DNS64 synthesizes an address under prefix A while routing sends the packet to a translator that only knows prefix B, DNS can succeed while the actual connection fails.

## How is an IPv4 address embedded in IPv6?

With a `/96` prefix, the first 96 bits are the prefix and the final 32 bits contain the IPv4 address. This illustrative example follows the format in RFC 6052:

```text
Pref64:        64:ff9b::/96
IPv4:          192.0.2.33
IPv4 in hex:   c0 00 02 21
Synthetic IPv6: 64:ff9b::c000:221
```

`192.0.2.33` is in a documentation-only range, so this example shows bit placement; it is not a reachable public service. A real deployment may use the Well-Known Prefix `64:ff9b::/96` within its permitted scope, or a Network-Specific Prefix configured by the organization.

Not every prefix is `/96`. RFC 6052 permits prefix lengths `/32`, `/40`, `/48`, `/56`, `/64`, and `/96`. With lengths shorter than `/96`, the IPv4 address is split around a reserved `u` octet and a suffix; the 32 IPv4 bits cannot always be appended directly to the prefix. The Well-Known Prefix is `/96`. When diagnosing a synthetic address, identify the exact `Pref64` and its length before extracting the IPv4 address.

## Trace one connection from DNS query to response

The addresses below are reserved for documentation. The client has IPv6 address `2001:db8:1::25`; the service has only IPv4 address `192.0.2.33:443`; the network uses `64:ff9b::/96` as an illustrative prefix.

| Step | What happens | Important detail |
| --- | --- | --- |
| 1. The application queries DNS | The client asks for `AAAA service.example`. | The initial question is about IPv6; the client has not sent a packet to the service yet. |
| 2. DNS64 finds an answer | The name has no `AAAA`, but it has `A = 192.0.2.33`. | DNS64 embeds the IPv4 address under `Pref64`, producing `64:ff9b::c000:221`. |
| 3. The client opens a flow | The client sends an IPv6 packet from `[2001:db8:1::25]:53000` to `[64:ff9b::c000:221]:443`. | The route for `64:ff9b::/96` must lead to NAT64. |
| 4. NAT64 creates a mapping | NAT64 reads the embedded IPv4 destination, allocates an IPv4 endpoint for the client, and translates the header. | An example IPv4-side flow is `198.51.100.10:41000` → `192.0.2.33:443`. |
| 5. The server responds | The server sends its response to `198.51.100.10:41000`. | Without matching state, NAT64 would not know which IPv6 client should receive the packet. |
| 6. NAT64 translates back | The translator looks up the mapping/session, changes the destination to the IPv6 client, and creates an IPv6 source from the server address. | The client sees a response from the synthetic address corresponding to `192.0.2.33`. |

A stateful NAT64 keeps a **binding** between the client's IPv6 transport address and the IPv4 transport address allocated by the translator. It also tracks a **session** to the remote endpoint so it can filter packets, update state, and reclaim resources at the right time. Table names and implementation details vary; the key idea is that replies are matched using state rather than guessed from the destination address.

When no state or static binding exists, the connection normally has to be initiated from the IPv6 side. That is why NAT64 does not automatically create an arbitrary inbound IPv4 service for every IPv6 client. Some reverse access can be configured with static bindings, but that is an explicit configuration choice, not a natural result of DNS64.

## Stateful NAT64 and SIIT keep different kinds of state

| Mechanism | How translation works | What to remember |
| --- | --- | --- |
| **Stateful NAT64** | Embeds IPv4 in the destination under `Pref64`; allocates an IPv4 address/port for an IPv6 flow; stores bindings and sessions to translate replies. | Shares one or more IPv4 addresses among IPv6 clients. State, ports, and timeouts are limited resources. RFC 6146 defines unicast TCP, UDP, and ICMP support; it does not automatically support every IP protocol. |
| **SIIT (stateless IP/ICMP translation)** | Translates headers using a configured address mapping, without creating per-flow state. | It can translate packets without a NAT64 session lookup, but still needs a usable address-mapping policy and firewall rules. “Stateless” does not mean “unconfigured” or “unprotected.” |

RFC 7915 describes the current SIIT algorithm and is also the header-translation component used by stateful NAT64. So “stateless/stateful” describes whether the translator keeps per-flow state; it does not remove the need to handle differences between IPv4 and IPv6 headers correctly.

## What must the translator change inside a packet?

This is more than replacing a 32-bit address with a 128-bit one. IPv4 and IPv6 have different header fields, and packets containing pseudo-headers or error messages may refer to the old address again.

| Component | What the translator must do |
| --- | --- |
| Source/destination addresses | Map IPv4 and IPv6 using `Pref64` or a NAT64 binding. Stateful NAT64 commonly allocates the client's source address/port from an IPv4 pool. |
| TTL and Hop Limit | Translate the corresponding field and decrement it as a router would. If it expires, generate an ICMP error appropriate for the sending side. |
| IPv4 header checksum | IPv6 has no equivalent header checksum, so this field is not copied unchanged. |
| TCP/UDP/ICMP checksums | TCP, UDP, and ICMP use pseudo-headers or checksums that differ between the two IP families. If address mapping is not checksum-neutral, the translator must recalculate checksums for TCP, UDP packets with a checksum, and ICMP. |
| Zero UDP checksum in IPv4 | IPv6 does not permit a zero UDP checksum. A stateless SIIT translator can calculate a checksum for a complete datagram or drop it by configuration; for fragmented UDP it cannot calculate the checksum itself and should drop the first fragment with a management event. A stateful NAT64 must reassemble fragments and calculate the checksum when resources are available; otherwise it must drop the packet. |
| ICMP errors | Translate error types/codes between ICMPv4 and ICMPv6, translate the quoted IP header, and update the outer message length/checksum. Do not decrement the TTL/Hop Limit of the quoted packet. |
| MTU and fragmentation | Adjust `Fragmentation Needed` / `Packet Too Big` signaling across the two IP families. If ICMP Packet Too Big is blocked or translated incorrectly, a connection may start successfully but stall on larger data because of a PMTU black hole. |

### Read the header in each translation direction

RFC 7915 preserves the meaning of corresponding fields, but it cannot copy the entire header unchanged. The table summarizes the main paths; source and destination addresses still need mapping under RFC 6052 or through NAT64 bindings.

| Field | IPv4 → IPv6 | IPv6 → IPv4 |
| --- | --- | --- |
| TOS / Traffic Class | Copy TOS to Traffic Class by default; the translator should let an administrator ignore it and set Traffic Class to zero. | Copy Traffic Class to TOS by default; the translator should let an administrator set TOS to a configured value. |
| Flow Label | Set to zero because IPv4 has no equivalent field. | There is no corresponding IPv4 field to preserve. |
| Length | IPv6 payload length is IPv4 Total Length minus the IPv4 header and options. | Create a 20-byte IPv4 header; Total Length includes this header and the IPv6 payload, after skipping extension headers that can be ignored. |
| Protocol / Next Header | Change ICMPv4 `1` to ICMPv6 `58`; copy other protocol numbers. | Change ICMPv6 `58` to ICMPv4 `1`; skip certain extension headers before selecting the final protocol. |
| TTL / Hop Limit | Map the corresponding value and decrement it exactly once because the translator routes the packet. If it expires, return the appropriate ICMP error. | Apply the same rule in the reverse direction; do not decrement both before and after replacing the header. |
| Header checksum | IPv4's header checksum has no IPv6 counterpart. | Calculate a new IPv4 checksum after creating the header. |
| Identification and fragmentation flags | Add an IPv6 Fragment Header only when the packet is already a fragment, or when DF is clear and the packet exceeds the translator's configured IPv6 MTU threshold. | If there is no Fragment Header, generate a new IPv4 Identification; set DF to zero when the translated IPv4 packet is at most 1260 bytes, and to one when it is larger. |

### How do fragments cross the translator?

**IPv4 to IPv6:** when an IPv4 fragment already exists, the translator carries its offset and “more fragments” flag into the IPv6 Fragment Header. The 16-bit IPv4 Identification occupies the low 16 bits of the IPv6 Identification; the high 16 bits are zero. ICMPv4 becomes ICMPv6 as it does for an unfragmented packet. If IPv4 DF is clear and the packet exceeds the minimum IPv6 MTU threshold, RFC requires the translator to ensure that output packets do not exceed the threshold; the algorithm recommends fragmentation using the configured value, which defaults to 1280 bytes. With a 40-byte IPv6 header and an 8-byte Fragment Header, each fragment can carry at most 1232 bytes of data.

Example: a 1500-byte IPv4 packet with a 20-byte header, DF=0, and ID=`0xBEEF` has 1480 bytes of data. At an IPv6 threshold of 1280, it can be split into payloads of 1232 and 248 bytes. The first IPv6 fragment is 1280 bytes, offset 0, M=1; the second is 296 bytes, offset `1232 / 8 = 154`, M=0. Both use IPv6 ID `0x0000BEEF`. If DF=1 and the next-hop MTU cannot carry the translated packet, the translator sends ICMPv4 `Fragmentation Needed` instead of fragmenting the packet itself.

**IPv6 to IPv4:** if IPv6 has a Fragment Header, the IPv4 ID comes from the low 16 bits of the IPv6 ID; M becomes MF, the offset is preserved, and DF is cleared so an IPv4 router can fragment further if needed. For example, IPv6 ID `0x12345678`, offset 154, and M=1 become IPv4 ID `0x5678`, offset 154, and MF=1. If IPv6 has no Fragment Header, the translator generates a new ID; the DF rule depends on the translated IPv4 packet size as shown in the table.

A stateful NAT64 must also recognize out-of-order fragments, limit reassembly memory to prevent resource exhaustion, and apply a timeout. For IPv4 UDP with a zero checksum, RFC 6146 requires reassembly and checksum calculation when resources are available; this differs from stateless SIIT. Fragmented ICMP/ICMPv6 is not translated by RFC 7915.

### ICMP changes by meaning, not just by type number

An IPv4 error code does not always have a one-to-one IPv6 equivalent. RFC 7915 translates the type/code, recalculates the ICMPv6 checksum with its pseudo-header, and translates the quoted IP header. This table covers the ICMP branches listed by RFC 7915; unlisted errors are generally dropped.

| Incoming ICMPv4 | Generated ICMPv6 |
| --- | --- |
| Echo Request type 8 / Echo Reply type 0 | Echo Request type 128 / Echo Reply type 129; recalculate the checksum. |
| Destination Unreachable type 3, codes 0–1 | Destination Unreachable type 1, code 0: no route to destination. |
| Type 3, code 2: protocol unreachable | Parameter Problem type 4, code 1; the pointer indicates Next Header. |
| Type 3, code 3: port unreachable | Destination Unreachable type 1, code 4. |
| Type 3, code 4: Fragmentation Needed | Packet Too Big type 2, code 0. Adjust the MTU for the header-size difference and do not set it below 1280. If the IPv4 router reports MTU=0, the translator uses RFC 1191 plateau values to estimate it. |
| Type 3, codes 5–8, 11–12 | Destination Unreachable type 1, code 0. |
| Type 3, codes 9–10, 13, 15 | Destination Unreachable type 1, code 1: administratively prohibited. |
| Type 3, code 14; type 4 Source Quench; type 5 Redirect; type 6 Alternate Host Address | Drop. |
| Time Exceeded type 11 | Time Exceeded type 3; preserve the code. |
| Parameter Problem type 12, code 0 or 2 | Parameter Problem type 4, code 0; translate the pointer if the field has a mapping. |
| Parameter Problem type 12, code 1; other unlisted types/codes; IGMP, Router Advertisement/Router Solicitation, Information Request, Timestamp, Address Mask, and unknown types | Drop under RFC 7915. |

| Incoming ICMPv6 | Generated ICMPv4 |
| --- | --- |
| Echo Request type 128 / Echo Reply type 129 | Echo Request type 8 / Echo Reply type 0; recalculate the checksum. |
| Destination Unreachable type 1, codes 0, 2, 3 | Destination Unreachable type 3, code 1: host unreachable. |
| Type 1, code 1: administratively prohibited | Destination Unreachable type 3, code 10. |
| Type 1, code 4: port unreachable | Destination Unreachable type 3, code 3. |
| Packet Too Big type 2 | Destination Unreachable type 3, code 4: Fragmentation Needed. Adjust MTU for the IPv4/IPv6 header difference and both path MTUs. |
| Time Exceeded type 3 | Time Exceeded type 11; preserve the code. |
| Parameter Problem type 4, code 0 | Parameter Problem type 12, code 0; translate the pointer if the field has a mapping. |
| Type 4, code 1: unrecognized Next Header | Destination Unreachable type 3, code 2: protocol unreachable. |
| Type 4, code 2; MLD, Neighbor Discovery, and unknown types/codes | Drop under RFC 7915. |

MTU translation in the two directions is not just a fixed addition or subtraction. When converting IPv4 `Fragmentation Needed` to IPv6 `Packet Too Big`, RFC 7915 requires a value no smaller than 1280 and uses the limits of both paths: `max(1280, min(MTU_ICMPv4 + 20, MTU_IPv6_path, MTU_IPv4_path + 20))`. If the IPv4 error carries an MTU of zero, the translator estimates it using the RFC 1191 plateaus. When converting IPv6 `Packet Too Big` to IPv4, adjust using `min(MTU_ICMPv6 − 20, MTU_IPv4_path, MTU_IPv6_path − 20)` and account for whether the quoted packet had a Fragment Header. These formulas show why copying the MTU field unchanged can make a sender choose packets that are too large or smaller than necessary.

An ICMP Parameter Problem pointer identifies the byte that caused the error in the original header. Some corresponding positions translate as follows: IPv4 `TTL=8` → IPv6 `Hop Limit=7`; `Protocol=9` → `Next Header=6`; a pointer into the IPv4 source address (`12–15`) → the start of the IPv6 source-address field (`8`); IPv4 destination address (`16–19`) → the start of the IPv6 destination-address field (`24`). In the reverse direction, IPv6 `Payload Length (4–5)` → IPv4 `Total Length (2)`; `Next Header (6)` → `Protocol (9)`; `Hop Limit (7)` → `TTL (8)`; IPv6 source address (`8–23`) → the start of the IPv4 source-address field (`12`); IPv6 destination address (`24–39`) → the start of the IPv4 destination-address field (`16`). A pointer to a removed field such as Flow Label or the IPv4 checksum has nowhere to point after translation, so the packet may be dropped.

When translating an ICMP error, the translator processes only the first embedded IP header; RFC requires dropping a payload with multiple nested headers. The quoted packet's TTL/Hop Limit is not decremented. If an RFC 4884 ICMP extension changes length, the translator updates its length field; an extension it does not understand is passed as opaque bytes, so an address inside may remain in the old IP family. An outer error can therefore be valid while its extension is no longer useful to the receiver.

### Options and extension headers mark compatibility boundaries

IPv4 options are generally ignored and are not carried into IPv6; an unexpired source-route option instead causes the packet to be dropped, and the translator should return ICMPv4 `Source Route Failed`. In the IPv6-to-IPv4 direction, Hop-by-Hop Options, Destination Options, and Routing Headers with `Segments Left = 0` are ignored. A Routing Header with nonzero `Segments Left` must not be translated; the translator should return ICMPv6 Parameter Problem. If an IPv6 fragment's Fragment Header points to another extension header (except ESP), RFC recommends dropping and logging that fragment.

Two details help explain less common cases:

- **The first fragment must contain the complete header chain.** RFC 7112 requires the first IPv6 fragment to include the entire chain from the IPv6 header through all extension headers to the upper-layer header. If it does not, a host should discard the fragment and may send ICMPv6 Parameter Problem, type 4, code 3, with pointer 0. This lets hosts and intermediate devices identify the packet's protocol or port; it does not make an extension header after the Fragment Header translatable. Under SIIT in RFC 7915, a Fragment Header that points to an extension header other than ESP (including AH) remains in the drop-and-log case.
- **An atomic fragment is not a piece waiting for another fragment.** It is a packet with a Fragment Header whose `Offset = 0` and `M = 0`. IPv6 processes it as a complete datagram, removes the Fragment Header, and passes it upward; other fragments with the same addresses and Identification must still be handled independently. In SIIT, RFC 7915 still maps the Identification, offset, and `M` flag to IPv4; for an atomic fragment, the output is one IPv4 datagram (`offset = 0`, `MF = 0`), not a fragment set. If another extension header follows the Fragment Header and it is not ESP, the SIIT compatibility rule above still applies.

Copying a protocol number does not guarantee that the protocol will work: RFC 7915 requires checksum updates for TCP, UDP, and ICMP when the mapping is not checksum-neutral, while support for other transport protocols is optional. Some protocols whose checksums cannot be recalculated or that protect the IP header, such as IPsec AH, may fail after translation.

Firewalls between the two networks therefore need to allow the ICMP errors required for operation, especially messages related to MTU. Blocking “all ICMP” can remove the feedback that lets a sender adjust packet size; the failure may appear only with larger data even though the initial TCP handshake succeeds.

## 464XLAT and DS-Lite solve different problems

**464XLAT** combines two translators: a client-side CLAT translates IPv4 traffic into IPv6 statelessly; a provider-side PLAT performs stateful NAT64 to IPv4. With the CLAT layer, an application that creates IPv4 sockets or uses an IPv4 literal can work over an IPv6-only access network within the supported architecture. 464XLAT targets client-server access to public IPv4 services; by itself, it does not provide full inbound IPv4 connectivity or every peer-to-peer pattern. For DNS-using applications, DNS64 may provide a direct NAT64 path and avoid double translation where appropriate.

**DS-Lite** does not translate an IPv4 header into IPv6 at the edge. The B4 element encapsulates the original IPv4 packet inside IPv6 so it can cross the provider's IPv6 network to an AFTR; the AFTR removes the tunnel and performs shared IPv4 NAT. The mechanisms serve different points: NAT64 connects an IPv6 endpoint to an IPv4 service through translation; DS-Lite carries IPv4 traffic across IPv6 infrastructure through encapsulation, then performs NAT44 at the provider.

| Design | At the client | Inside the provider network | Distinction |
| --- | --- | --- | --- |
| NAT64 + DNS64 | The application uses a name; DNS64 synthesizes an AAAA record. | NAT64 translates IPv6 ↔ IPv4 and keeps state. | It does not help every application with an IPv4 literal or an IPv4 address embedded in payload data. |
| 464XLAT | CLAT translates IPv4 ↔ IPv6 for an IPv4 application. | PLAT/NAT64 translates IPv6 ↔ IPv4 again. | There are two translation stages; this is not an IPv4 tunnel. |
| DS-Lite | The client continues to send IPv4 packets; B4 encapsulates them. | AFTR terminates the tunnel and performs NAT44. | The inner IP packet remains IPv4 while it travels through the IPv6 tunnel. |

## DNSSEC and cases DNS64 cannot fix by itself

DNS64 synthesizes a new DNS answer from authoritative data. A synthetic `AAAA` is not an original `AAAA` record signed by the domain owner. Because DNSSEC is designed to detect modified answers, DNS64 and DNSSEC need an explicit arrangement: a DNS64 resolver can validate the original data and then synthesize according to its design, but a client that validates DNSSEC itself cannot automatically treat a synthetic `AAAA` as a signed authoritative answer. A DNS64-aware model or synthesis at the client can handle this case.

DNS64 is not an application proxy either. If an application has only an IPv4 literal and does not use DNS to look up a name, DNS64 has no `AAAA` query to synthesize. Likewise, an application that embeds IPv4 addresses in payloads, uses its own resolver, or is incompatible with NAT may need another transition mechanism. 464XLAT handles some cases where an application emits IPv4 packets at the client, but it does not make every IPv4 protocol compatible.

When a client needs to find `Pref64`, RFC 7050 describes querying `AAAA` for `ipv4only.arpa` and recognizing known IPv4 addresses inside the synthesized response. This discovers a prefix through DNS; it does not prove that NAT64 is healthy or that the destination service is reachable.

## Trace a failure one layer at a time

1. Query the resolver the client actually uses: compare `A` and `AAAA` for the same name. If there is no real AAAA record, check whether DNS64 synthesized one from the A record.
2. Decode the synthetic address using the correct `Pref64` and prefix length. Do not assume every deployment uses `/96`.
3. Check the host's route to the synthetic address and confirm that it leads to a NAT64 with that prefix. DNS64 and the translator must agree on the prefix.
4. Capture packets on both the IPv6 and IPv4 sides of the translator. If an IPv6 SYN enters but no IPv4 packet leaves, check prefix/routing, policy, state capacity, and supported protocols.
5. If the IPv4 packet reaches the server but the response does not reach the client, check the mapping/session, filtering, timeout, and return route.
6. If the handshake succeeds but large transfers stall, check ICMPv4/ICMPv6 Packet Too Big, PMTUD, and fragment handling across the translator.
7. If only one application fails, determine whether it uses system DNS, a private resolver, an IPv4 literal, IPv4 sockets, or embeds addresses in payloads. Then check whether the network provides CLAT/464XLAT.

An AAAA synthesized by DNS confirms the name-discovery step. It does not prove that packets reached the translator, state was created, a return path exists, or the MTU is suitable.

## Check your understanding

**A name has only `A = 192.0.2.33`, and DNS64 uses `64:ff9b::/96`. Which 32 bits hold the IPv4 address?** The last 32 bits; the synthetic address is `64:ff9b::c000:221`. This is a documentation example, not a public service address.

**DNS64 synthesized an AAAA record, so NAT64 needs no state?** No. The AAAA record only lets the client choose an IPv6 destination. Stateful NAT64 needs bindings/sessions to allocate an IPv4 endpoint and match replies.

**Can an IPv6-only client receive a new inbound IPv4 connection just because DNS64 created an AAAA record?** Usually not. Without existing state, the connection must normally be initiated from the IPv6 side; inbound access needs a static binding or another design.

**Is 464XLAT like DS-Lite because both carry traffic over IPv6?** No. 464XLAT translates packets at the client and again at the provider; DS-Lite keeps the IPv4 packet inside an IPv6 tunnel to an AFTR for NAT44.

**A TCP handshake succeeds but a large file stalls. Should you only check DNS?** No. DNS may already be working. Check MTU, ICMP Packet Too Big, fragmentation, and packets in both directions through the translator.

## Read next

Read [IPv6: addressing, scope, and autoconfiguration](/en/notes/network/ipv6-addressing-autoconfiguration/) to understand host addresses and routes; [Firewalls, NAT, and Connection Tracking](/en/notes/network/firewalls-nat-conntrack/) to separate translation from filtering policy; and [NAT traversal: STUN checks, ICE selects, TURN relays](/en/notes/network/nat-traversal-stun-turn-ice/) to compare NAT64 with how peers find paths through NAT.

## Standards and references

- [RFC 6052 — embedding IPv4 addresses in IPv6](https://www.rfc-editor.org/rfc/rfc6052.html)
- [RFC 6147 — DNS64](https://www.rfc-editor.org/rfc/rfc6147.html), [RFC 6146 — stateful NAT64](https://www.rfc-editor.org/rfc/rfc6146.html)
- [RFC 7915 — stateless IP/ICMP translation](https://www.rfc-editor.org/rfc/rfc7915.html), [RFC 1191 — IPv4 Path MTU Discovery](https://www.rfc-editor.org/rfc/rfc1191.html)
- [RFC 7112 — integrity of IPv6 header chains in fragments](https://www.rfc-editor.org/rfc/rfc7112.html), [RFC 8200 §4.5 — IPv6 fragment processing and reassembly](https://www.rfc-editor.org/rfc/rfc8200.html#section-4.5), [RFC 6946 — processing atomic fragments](https://www.rfc-editor.org/rfc/rfc6946.html)
- [RFC 7050 — discovering a translation prefix through `ipv4only.arpa`](https://www.rfc-editor.org/rfc/rfc7050.html)
- [RFC 6877 — 464XLAT](https://www.rfc-editor.org/rfc/rfc6877.html), [RFC 6333 — DS-Lite](https://www.rfc-editor.org/rfc/rfc6333.html)
