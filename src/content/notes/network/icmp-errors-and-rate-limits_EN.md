---
title: "ICMP Error Messages and Rate Limiting"
category: "Network"
tags: ["network", "icmp", "firewall", "diagnostics"]
description: "Read ICMP by type/code, match quoted packets to their original flow, and understand rate limiting, Redirect, and IPv4/IPv6 translation."
updated: 2026-10-29
sources:
  - title: "Internet Control Message Protocol (RFC 792)"
    url: "https://www.rfc-editor.org/rfc/rfc792.html"
  - title: "Internet Control Message Protocol (ICMP) Parameters — IANA registry"
    url: "https://www.iana.org/assignments/icmp-parameters"
  - title: "Requirements for Internet Hosts — Communication Layers (RFC 1122)"
    url: "https://www.rfc-editor.org/rfc/rfc1122.html"
  - title: "Requirements for IP Version 4 Routers (RFC 1812)"
    url: "https://www.rfc-editor.org/rfc/rfc1812.html"
  - title: "Neighbor Discovery for IP version 6 (RFC 4861)"
    url: "https://www.rfc-editor.org/rfc/rfc4861.html"
  - title: "Internet Control Message Protocol (ICMPv6) (RFC 4443)"
    url: "https://www.rfc-editor.org/rfc/rfc4443.html"
  - title: "Extended ICMP to Support Multi-Part Messages (RFC 4884)"
    url: "https://www.rfc-editor.org/rfc/rfc4884.html"
  - title: "Recommendations for Filtering ICMPv6 Messages in Firewalls (RFC 4890)"
    url: "https://www.rfc-editor.org/rfc/rfc4890.html"
  - title: "ICMP Attacks against TCP (RFC 5927)"
    url: "https://www.rfc-editor.org/rfc/rfc5927.html"
  - title: "IP/ICMP Translation Algorithm (RFC 7915)"
    url: "https://www.rfc-editor.org/rfc/rfc7915.html"
  - title: "IPv6 Path MTU Discovery (RFC 8201)"
    url: "https://www.rfc-editor.org/rfc/rfc8201.html"
translationKey: "network/icmp-errors-and-rate-limits"
---

When IP cannot forward a packet as intended, ICMP may send a message back to the source. To read it correctly, answer three questions: which packet caused the message, what do Type and Code say, and what is the receiving device allowed to infer from it?

## Read Type and Code under the right version

ICMPv4 is carried in IPv4 with Protocol `1`; ICMPv6 is carried in IPv6 with Next Header `58`. A message begins with Type, Code, and a checksum. Do not look up an IPv4 Code in the IPv6 table: errors with similar names do not necessarily use the same numbers or processing rules.

ICMPv6 reserves Types below `128` for error messages and Types `128` and above for informational messages. Do not blindly apply that range boundary to every ICMPv4 registry. The table below summarizes common errors; it does not list every allocated code.

| Situation | ICMPv4 | ICMPv6 | How to interpret it |
| --- | --- | --- | --- |
| No route found | Destination Unreachable, type 3/code 0 | Destination Unreachable, type 1/code 0 | The device has no suitable forwarding route. |
| Destination/host unreachable | Type 3, commonly code 1 | Type 1, commonly code 3 | The reason may involve neighbor resolution or destination state; do not immediately conclude that the machine is powered off. |
| UDP port has no listener | Type 3/code 3 | Type 1/code 4 | The packet reached the host but no application is listening on that port, or the stack handled it under a local policy. |
| Packet too large to forward | Type 3/code 4, *Fragmentation Needed* | Packet Too Big, type 2/code 0 | The sender needs to reduce packet size; see [Path MTU Discovery](/en/notes/network/path-mtu-discovery-black-hole/). |
| TTL/Hop Limit expired | Time Exceeded, type 11/code 0 | Time Exceeded, type 3/code 0 | This may be a traceroute probe, but it can also indicate a route or forwarding loop problem. |
| Fragment reassembly timed out | Time Exceeded, type 11/code 1 | Time Exceeded, type 3/code 1 | The destination node did not receive enough fragments to reassemble the datagram before its timer expired. |
| Invalid or unrecognized header | Parameter Problem, type 12 | Parameter Problem, type 4 | A pointer may identify the problematic field/header; the specific Code depends on the IP version. |

These two Time Exceeded codes describe different events. **Code `0`** means the TTL/Hop Limit reached `0` while a packet was being forwarded, so the node that detected this discarded it. **Code `1`** means the destination received some fragments but was still missing one or more; when the reassembly timer expires, it discards the incomplete datagram and may report the error to the source under [RFC 792 §3.2](https://www.rfc-editor.org/rfc/rfc792.html#section-3.2) or [RFC 4443 §3.3](https://www.rfc-editor.org/rfc/rfc4443.html#section-3.3). ICMP may be filtered, rate-limited, or lost itself, so the absence of Code `1` does not prove that every fragment arrived.

For ICMPv6 type `4`, Code `0` reports an erroneous header field, Code `1` an unrecognized Next Header, and Code `2` an unrecognized IPv6 option. The Pointer identifies the byte in the original packet where the problem was found. Reading both Code and Pointer tells us where parsing failed instead of only saying that the packet was rejected.

ICMPv4 Type `12` uses a different set of Codes. **Code `0`** means the Pointer identifies the IPv4 header octet where the error was detected. **Code `1`** is [registered by IANA](https://www.iana.org/assignments/icmp-parameters) for a missing required option; this is a specialized case tied to an option that requires it, not another name for every unfamiliar option. **Code `2`** means a bad length, such as an invalid `IHL` or `Total Length`. Under [RFC 7915](https://www.rfc-editor.org/rfc/rfc7915.html), translating Code `0` or `2` to IPv6 can produce ICMPv6 Type `4` Code `0` when the Pointer maps to a corresponding IPv6 byte; Code `1` has no corresponding translation and is dropped. When reading an error across a translator, check both the original Code and whether its field can be represented in the other IP version; Type `12` alone does not tell you the resulting message.

Port Unreachable is a useful example. If a host receives a UDP datagram for a port with no listener, its kernel may generate an ICMP error. That does not guarantee the UDP sender application will receive an asynchronous error: delivery to the socket depends on the API, configuration, and operating system. A packet capture may show ICMP reaching the host while the program keeps waiting and eventually times out.

## Why does the error quote part of the original packet?

An ICMP error commonly includes the IP header of the packet that caused it and the initial payload bytes. The quoted portion tells the receiver which protocol and, if enough bytes are present, which addresses and ports were involved. The kernel uses this information with local state to match an error to a socket or flow; it is not a complete copy for the application to read as data.

The book's example shows a 52-byte ICMPv4 Port Unreachable message, **excluding the outer IPv4 header**: 4 initial ICMP bytes, 4 reserved bytes, a quoted 20-byte IPv4 header, an 8-byte UDP header, and the first 16 bytes of a TFTP request (`4 + 4 + 20 + 8 + 16 = 52`). The eight UDP bytes are enough to reveal the ports of the offending flow; the TFTP bytes show that it was a file-read request. The value 52 belongs to this packet example. Actual quote lengths depend on the message, original packet size, and implementation.

An ICMPv6 error must quote as much of the offending packet as possible without making the message exceed the minimum IPv6 MTU. Packet Too Big also has an MTU field that reports the size the router can carry on the next hop; the quote helps the endpoint match the PTB to a packet it sent. PTB is a distinct ICMPv6 message, not Destination Unreachable.

Some error types support ICMP extensions under [RFC 4884](https://www.rfc-editor.org/rfc/rfc4884.html), including Destination Unreachable and Time Exceeded. The RFC does not define an extension for ICMPv6 Packet Too Big because that message has no room for the required length field. When present, an extension follows the quote: a 32-bit header carries a version, reserved bits, and checksum; one or more objects follow. Each object has a length, class number, C-Type, and payload, so a parser can tell which structure comes next. RFC 4884 uses a length value to mark the boundary between the quote and extension; when an extension is present, the quote contains at least 128 bytes and is padded for alignment. Extensions can carry interface or next-hop data, but they remain optional.

## When must a node not generate an ICMP error?

If every bad packet triggered an error, two nodes could create an endless error loop or a broadcast storm. The standards therefore limit when a node may originate a message.

For IPv4, a router does not generate an error in response to another ICMP error; it does not respond to packets sent to broadcast or multicast addresses, non-initial fragments, or packets whose source does not identify a single host. A router may also rate-limit errors.

For IPv6, an ICMPv6 error must not be generated in response to another ICMPv6 error or a Redirect. Errors are also generally suppressed for packets sent to multicast, link-layer multicast/broadcast, or a source that does not uniquely identify one node. Remember two multicast exceptions: Packet Too Big may still be needed for multicast PMTUD; Parameter Problem code 2 may report an IPv6 option whose action bits say to send an error even when the offending packet's destination is multicast. Do not copy IPv4 rules directly onto ICMPv6.

## Redirect changes the path for later packets

A Redirect does not mean that the current packet was dropped. The router still forwards it, while telling the host that later packets to the same destination should use a better next hop. It is a mechanism for a router to tell a host about its next hop, not a general routing protocol between routers.

Suppose host `H` sends a packet to destination `D` through router `R2`, but `R1` is a better next hop on the same link as `H`. `R2` receives the packet, forwards it to `R1`, and sends a Redirect back to `H`. Because the current packet was forwarded, the application may receive a normal response; the Redirect affects the host's next-hop choice for later traffic to `D`.

| | ICMPv4 | ICMPv6 |
| --- | --- | --- |
| Type/Code | Type `5`; Code `1` is a host Redirect, and Code `3` is a host-and-Type-of-Service Redirect. Routers must support Code `1`, should be able to generate Code `3`, and must not generate Codes `0` or `2` for network Redirects because their scope is ambiguous under CIDR. | Type `137`, Code `0`; this is an informational ICMPv6 message and part of Neighbor Discovery. |
| Where the next hop appears | The Gateway field contains the IPv4 address of the router or host that `H` should use; the quote helps identify the original packet and `D`. | The Destination field retains `D`. The Target is router `R1`'s link-local address; if `D` itself is an on-link neighbor, Target must equal Destination. |
| Host acceptance | Under RFC 1122, a host should discard the message if it did not come from the current first-hop gateway for `D` or if the new gateway is not on the connected subnet. | The host checks a link-local source, Hop Limit `255`, checksum, Code `0`, a minimum length of 40 bytes, the current first-hop router for `D`, a non-multicast Destination, a valid Target form, and valid options. |

For ICMPv4, a router may send a Redirect only when the packet leaves through the same physical interface on which it arrived, the original packet's source address is on the same logical subnet as the next hop, and the packet does not use a source-route option. The source address of the ICMP Redirect itself must also be on the same logical subnet as `D`. A router that uses a routing protocol must not use learned Redirects to choose forwarding paths; a router that does not use a routing protocol may do so only if configured to allow it. In a CIDR network, RFC 1812 requires routers to use host Redirects rather than network Redirects; the host therefore adjusts the route for `D`, not an assumed entire prefix.

For ICMPv6, a router should send a Redirect when it forwards a packet that is not explicitly addressed to itself, the source identifies a neighbor, the destination is unicast, and the router knows that a better next hop resides on the same link as the source. RFC 4861 requires routers to rate-limit Redirects. The Target field names where later packets should go; if the target is a router, its link-local address is used. If Target equals Destination, the destination is being identified as on-link. The message may include a **Target Link-Layer Address** to update the Neighbor Cache and a **Redirected Header** containing as much of the original packet as fits under the MTU limit. Under RFC 4861, the host should update its Destination Cache for every flow to `D`, regardless of the Flow Label in the quoted header. If the Target Link-Layer Address changes a Neighbor Cache entry's link-layer address, the entry is marked `STALE` so reachability can be checked again. An IPv6 router must not update its own routing table when it receives a Redirect.

The two defined options for an IPv6 Redirect are **Target Link-Layer Address** and **Redirected Header**. An unrecognized option is ignored; a recognized option not intended for Redirect is also ignored. Every included option must have a nonzero length. A host must not reject a Redirect only because Target is outside the link's configured prefixes: part of the Redirect's meaning is that the target can be used on-link.

These IPv6 checks are not cryptographic authentication: Hop Limit `255` prevents a message forwarded from another link, while the link-local source and current-first-hop check associate it with the current router; they do not prove that a device on the same link is authorized to make the claim. IPv4 also relies on the current gateway address and subnet checks, not a cryptographic signature. When investigating a surprising route change, check the interface, current gateway, quoted packet, and Redirect policy instead of treating a captured message as proof that the new route is safe.

## What changes when replies are rate-limited?

A router or kernel limits the number of errors it originates so a stream of bad packets cannot consume all bandwidth or control-plane resources. RFC 4443 requires a node to limit the rate of **ICMPv6 errors it originates**; a token bucket is recommended so that a short burst can pass without making every closely spaced response disappear. Devices may have different limits by message, interface, or control plane.

If the first few probes receive replies and later ones show `*`, the control plane may be rate-limiting. That does not by itself prove that the data plane stopped forwarding. Do not treat a number from one device's example as a default for Linux or another router.

## What should a firewall allow?

There is no single ICMP allowlist that fits every firewall placement. A host firewall, edge router, and bridge switch have different jobs. Consider IP version, Type/Code, direction, flow state, interface, and whether the message is expected in that topology.

Blocking all ICMP makes diagnostics and Path MTU Discovery less reliable. Blocking PTB or Fragmentation Needed can leave a TCP handshake working while large data stalls. In IPv6, ICMPv6 also carries Neighbor/Router Discovery and MLD; [RFC 4890](https://www.rfc-editor.org/rfc/rfc4890.html) provides recommendations by network role. Use it as a basis for policy, not as an ACL to copy into every environment.

An ICMP error can be spoofed to make an endpoint believe an error belongs to its flow when it does not. The endpoint needs to match the quoted packet against traffic and state it actually has; a firewall/router should avoid generating arbitrary replies. RFC 5927 analyzes how spoofed ICMP can affect TCP. For PTB, the endpoint needs to verify that the message corresponds to a packet it sent and must not lower IPv6 PMTU below the minimum; see [RFC 8201](https://www.rfc-editor.org/rfc/rfc8201.html).

## A translator must convert both the message and its quoted packet

When a gateway translates IPv4 to IPv6 or the reverse, it cannot just replace the Type. The IP header, ICMP Type/Code/checksum, and quoted original packet all need to be mapped under [SIIT, RFC 7915](https://www.rfc-editor.org/rfc/rfc7915.html). The ICMPv6 checksum uses a pseudo-header while ICMPv4 does not; IPv4 and IPv6 headers also differ in length, so MTU handling matters.

Not every ICMP message has a corresponding type in the other version. An unsupported message may be dropped, and an error crossing NAT64 or another translator may look different from one on a native IPv4 or IPv6 path. When diagnosing, record which IP version each endpoint uses and where the translator sits.

## Check your understanding

**A packet capture shows IPv6 type 2 from a router. What should the sender do?** It is Packet Too Big. The endpoint should match the message to a packet it sent, reduce the size for the relevant path, and retry the data; the router does not fragment the packet for the sender.

**Traceroute shows `*` after several responding hops. Can we say the data path ends there?** Not yet. A probe or ICMP reply may be filtered/rate-limited while the router still forwards application traffic. Compare other probes and check the application flow.

**The destination receives fragments `0` and `2` of a three-fragment datagram, but fragment `1` never arrives. When the reassembly timer expires, how should the two Time Exceeded codes be distinguished?** If the destination sends an error, IPv4 uses Type `11` Code `1`, and IPv6 uses Type `3` Code `1`: the datagram could not be reassembled. This is not Code `0` from a router whose TTL/Hop Limit expired. The destination might also be unable to send, or might suppress, the ICMP error because of policy, rate limiting, or packet loss.

**Why not send an ICMP error for every packet with a problem?** An error could trigger another error, creating a loop or a response flood. Source rules and rate limits reduce that risk.

**What does IPv4 Type `12` Code `2` report, and does Code `1` mean the same thing?** Code `2` reports a bad length; Code `1` is specifically for a missing required option. If a translator maps Code `2` to IPv6, the result may be Type `4` Code `0` when the Pointer can be translated; do not infer that mapping from the Type name alone.

**Host sends a packet to `D` through `R2`, receives a valid Redirect to `R1`, and the application still gets a reply. Is that a contradiction?** No. Router `R2` forwarded the current packet to `R1`; the Redirect changes the next hop only for later packets. The host still needs to validate the Redirect under the rules for the correct IP version before updating its route or destination cache.

Reading ICMP correctly means matching the **message to the original packet** before inferring anything about the path. Type/Code identifies the event; the quoted packet, route, state, and policy help determine whether it applies to the flow being investigated.
