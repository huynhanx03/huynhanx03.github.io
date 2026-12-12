---
title: "IPv6 Extension Headers: How a Packet Is Processed"
category: "Network"
tags: ["network", "ipv6", "extension header", "fragmentation"]
description: "Trace the Next Header chain, see where each packet component is processed, and understand IPv6 fragmentation."
updated: 2026-10-29
sources:
  - title: "Internet Protocol, Version 6 (RFC 8200)"
    url: "https://www.rfc-editor.org/rfc/rfc8200.html"
  - title: "Transmission and Processing of IPv6 Extension Headers (RFC 7045)"
    url: "https://www.rfc-editor.org/rfc/rfc7045.html"
  - title: "Operational Security Considerations for IPv6 Networks (RFC 9099)"
    url: "https://www.rfc-editor.org/rfc/rfc9099.html"
  - title: "IPv6 Segment Routing Header (RFC 8754)"
    url: "https://www.rfc-editor.org/rfc/rfc8754.html"
  - title: "Deprecation of Type 0 Routing Headers in IPv6 (RFC 5095)"
    url: "https://www.rfc-editor.org/rfc/rfc5095.html"
  - title: "Implications of Oversized IPv6 Header Chains (RFC 7112)"
    url: "https://www.rfc-editor.org/rfc/rfc7112.html"
  - title: "Handling of Overlapping IPv6 Fragments (RFC 5722)"
    url: "https://www.rfc-editor.org/rfc/rfc5722.html"
  - title: "Neighbor Discovery for IPv6 (RFC 4861)"
    url: "https://www.rfc-editor.org/rfc/rfc4861.html"
translationKey: "network/ipv6-extension-headers-and-nd"
---

The IPv6 base header is always 40 bytes. When a packet needs additional information, **extension headers** follow the base header. The `Next Header` field in each header identifies what comes next; to find the transport header, follow the entire chain rather than assuming TCP/UDP immediately follows IPv6.

For example, `IPv6 (Next Header = Destination Options) → Destination Options (Next Header = UDP) → UDP` means UDP follows an extension header. IPv6 `Payload Length` includes extension headers and the payload, but not the 40-byte base header. A `Next Header` value of `59` means there is no next header.

## Extension headers to recognize

| Header | Purpose | Where it is mainly processed |
| --- | --- | --- |
| Hop-by-Hop Options | Carries options that may be processed along the path | Appears immediately after the base header; routers process it only when configured, so do not assume every router reads the option. |
| Destination Options | Carries options for one or more specified destinations | Processed by the corresponding destination node; its position depends on the chain. |
| Routing | Describes path processing in a supported routing mechanism | Processed by nodes participating in that routing mechanism; it does not let an application choose arbitrary Internet routes. |
| Fragment | Splits a packet at the source to fit the PMTU, then reassembles it at the destination | Created by the source; reassembled at the destination; intermediate routers do not fragment. |
| AH / ESP | Provides functions belonging to IPsec | Processed by endpoints under their security configuration; the header alone does not prove a policy is enabled. |

RFC 8200 recommends an order for sources that create packets with multiple extension headers: IPv6 base, Hop-by-Hop Options, Destination Options before Routing, Routing, Fragment, AH, ESP, final Destination Options, then the upper-layer header. In this order, Destination Options appears at most twice: once for intermediate destinations listed in a Routing header and once for the final destination. This is a source ordering recommendation, not a reason for a parser to assume every packet follows it. Packet captures and debuggers must follow the actual `Next Header` chain.

## How IPv6 options handle an unknown type

Hop-by-Hop Options and Destination Options contain **type–length–value (TLV)** items: the first byte identifies the option type, the next byte gives the data length, and the remaining bytes hold its data. Options are processed in the order they appear. Because an implementation may encounter a new option it does not understand, the two highest bits of `Option Type` determine the action:

| Two high bits | Action when the node does not recognize the option |
| --- | --- |
| `00` | Skip this option and continue through the header. |
| `01` | Discard the packet. |
| `10` | Discard the packet and send ICMPv6 Parameter Problem to the source, even if the destination is multicast. |
| `11` | Discard the packet; send ICMPv6 Parameter Problem only if the destination is not multicast. |

The third bit from the left indicates whether the option data may change in transit; this matters when checking AH. These bits are part of the Option Type code, not independent flags. When debugging an unfamiliar packet, the first option byte tells you whether an unaware node skips it, drops the packet, or reports an error.

## Extension headers on real paths

IPv6 allows multiple extension headers, but that does not mean every router, firewall, load balancer, or tunnel on the Internet handles every header the same way. Some devices forward normally, some need additional parsing, and some policies block types that have not been configured. A packet with extension headers may therefore encounter interoperability or processing delays.

Firewall policy should consider the actual header chain and the traffic that needs to pass; blindly blocking every extension header can drop legitimate traffic, while allowing every header without limits expands the processing surface. Hop-by-Hop Options needs particular review against the network design and devices: the specification allows routers to process it when explicitly configured; it does not require every router to parse options in every packet. Consult IPv6 operational guidance when setting policy rather than inferring it from the base specification alone.

### Current routing headers

Segment Routing over IPv6 (SRv6) uses the **Segment Routing Header (SRH)** to carry a segment list within a network domain configured to support it. `Segments Left` indicates how many segments remain to be processed; SR routers/endpoints forward the packet according to that domain's policy and segment list. SRH is a path-control tool for managed infrastructure, not an application source route for the public Internet.

### Firewall policy must distinguish Routing Header types

IPv6 **Routing Header Type 0 (RH0)** has been deprecated. Its address list could repeat the same routers, causing a packet to travel back and forth many times, amplify traffic along a path between networks, and create a DoS. RFC 5095 requires nodes to stop performing the old RH0 processing.

That does not mean every Routing Header should be blocked. A firewall that blindly blocks all Routing Headers can break legitimate mechanisms such as Mobile IPv6 Type 2 and obstruct other routing-header uses. Policy should identify the header type, reject RH0, and evaluate other types against the mechanisms, peers, and network domains that actually need them; for example, an SRH belongs within a managed SRv6 domain. In a capture, `Next Header = 43` only says that a Routing Header follows; inspect `Routing Type` and how that header is used before deciding whether the packet meets policy. See [Mobile IPv6](/en/notes/network/mobile-ip-home-and-care-of-address/) to follow the distinct role of Type 2.

## Fragmentation: the sender splits, the destination reassembles

An IPv6 router does not split a packet in transit. If a packet is larger than the Path MTU, the router sends ICMPv6 Packet Too Big so the sender can reduce its size. If a protocol needs to send a datagram larger than the PMTU, the **sender** adds a Fragment header; each fragment shares an Identification value, uses an offset in 8-byte units, and has an `M` flag indicating whether more fragments follow. Fragments can arrive out of order, but the destination passes the datagram upward only after it has enough data to reassemble it.

### Calculate one Fragment-header example

Assume an MTU of `1,500` bytes and no extension header other than the Fragment header. The IPv6 base header uses `40` bytes and the Fragment header uses `8`, leaving at most `1,452` bytes for original data in each fragment. Every fragment except the last must carry a data length divisible by `8`, so the usable amount is `1,448` bytes, the largest multiple of `8` that does not exceed `1,452`.

In the *TCP/IP Illustrated* example, `ping` sends `3,952` data bytes; adding the `8`-byte ICMPv6 Echo header gives an IPv6 payload of `3,960` bytes to fragment. Adding the base header makes the original packet `4,000` bytes long. The first two fragments carry `1,448` data bytes each, and the last carries `1,064`:

| Fragment | Bytes in original fragmentable data | `Fragment Offset` | Byte position (`Offset × 8`) | IPv6 `Payload Length` | Total packet length | `M` |
| --- | --- | ---: | ---: | ---: | ---: | ---: |
| 1 | `0–1447` | `0` | `0` | `8 + 1448 = 1456` | `40 + 1456 = 1496` | `1` |
| 2 | `1448–2895` | `181` | `1448` | `1456` | `1496` | `1` |
| 3 | `2896–3959` | `362` | `2896` | `8 + 1064 = 1072` | `1112` | `0` |

All three fragments share the same Identification value. `M=1` on the first two says another fragment follows; `M=0` marks the last. Each fragment's `Payload Length` includes its Fragment header and fragment data, but not the 40-byte IPv6 base header. The packet totals above exclude Ethernet headers. If additional extension headers belong to the unfragmentable part, each fragment has less room for this data than in the example.

The Fragment header is `8` bytes: `Next Header` (8 bits), `Reserved` (8), `Fragment Offset` (13), `Res` (2), the `M` flag (1), and `Identification` (32). An `Offset` of `181` means the fragment starts at byte `181 × 8 = 1,448` from the start of the fragmentable part, not at byte 181.

The first fragment must contain the complete header chain through the upper-layer header so the receiving device can identify the transport/protocol; overlapping IPv6 fragments are invalid. Reassembly consumes buffers, and a lost fragment can prevent the whole datagram from completing. For ordinary traffic, prefer PMTUD/PLPMTUD and packet sizes that fit the path over relying on fragmentation. See [Path MTU Discovery](/en/notes/network/path-mtu-discovery-black-hole/) and [IPv4 fragmentation](/en/notes/network/ipv4-fragmentation-details/) for a comparison.

## Where does Neighbor Discovery fit?

Neighbor Discovery runs over ICMPv6, meaning the IPv6 chain has `Next Header = 58`; it is not an extension header. NS/NA resolve neighbors, RS/RA discover routers and advertise configuration, and DAD checks for duplicate addresses. See [ARP and IPv6 Neighbor Discovery](/en/notes/network/arp-and-neighbor-discovery/) to trace the messages, cache, and security limits.

## Summary

- The IPv6 base header is 40 bytes; `Next Header` links to extensions or an upper-layer header.
- Follow the actual header chain instead of assuming the transport header immediately follows the base header.
- TLV options define how an implementation handles an option it does not recognize; the first two Option Type bits select skip, discard, or ICMPv6 reporting.
- Routers, firewalls, and middleboxes may process extension headers differently; use deliberate, specific policy.
- SRH controls paths inside a network domain that supports SRv6.
- IPv6 routers do not fragment; the sender may add a Fragment header and the destination reassembles.
- ICMPv6 Neighbor Discovery is not an extension header; it is identified by Next Header 58.

## Check your understanding

**Is TCP always at byte 40 because the IPv6 base header is 40 bytes?** No. One or more extension headers may appear before TCP.

**Can a firewall assume `Next Header = 60` means the packet is UDP?** No. Value 60 identifies Destination Options; its own Next Header field must be read.

**Will a node that does not recognize an option whose first two bits are `11` send Parameter Problem for a multicast packet?** No. It discards the packet but suppresses the error message when the destination is multicast.

**Does an IPv6 router fragment a packet when the MTU is too small?** No. It sends Packet Too Big; the sender adjusts the size or creates fragments.

**In a capture, what do `Fragment Offset = 181` and `M = 1` tell you?** The fragment starts at byte `181 × 8 = 1,448` of the fragmentable data, and `M = 1` says another fragment follows.

**Is Neighbor Solicitation an extension header?** No. NS is an ICMPv6 message with IPv6 Next Header 58.

## Further reading

See [ICMPv6 and Neighbor Discovery](/en/notes/network/arp-and-neighbor-discovery/) for RS/RA/NS/NA, and [IPsec](/en/notes/network/ipsec-ike-esp-modes/) for AH/ESP.
