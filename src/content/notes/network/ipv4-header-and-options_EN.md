---
title: "IP Headers: Reading IPv4 and IPv6"
category: "Network"
tags: ["network", "ip", "ipv4", "ipv6", "packet header"]
description: "Read important IP fields, understand checksums and DSCP/ECN, and recognize the limits of IPv4 options."
updated: 2026-10-28
sources:
  - title: "Internet Protocol (RFC 791)"
    url: "https://www.rfc-editor.org/rfc/rfc791.html"
  - title: "Internet Protocol, Version 6 (RFC 8200)"
    url: "https://www.rfc-editor.org/rfc/rfc8200.html"
  - title: "IPv6 Flow Label Specification (RFC 6437)"
    url: "https://www.rfc-editor.org/rfc/rfc6437.html"
  - title: "Definition of the Differentiated Services Field (RFC 2474)"
    url: "https://www.rfc-editor.org/rfc/rfc2474.html"
  - title: "Assured Forwarding PHB Group (RFC 2597)"
    url: "https://www.rfc-editor.org/rfc/rfc2597.html"
  - title: "An Expedited Forwarding PHB (RFC 3246)"
    url: "https://www.rfc-editor.org/rfc/rfc3246.html"
  - title: "Explicit Congestion Notification (RFC 3168)"
    url: "https://www.rfc-editor.org/rfc/rfc3168.html"
  - title: "Accurate ECN Feedback in TCP (RFC 9768)"
    url: "https://www.rfc-editor.org/rfc/rfc9768.html"
  - title: "Filtering of IPv4 Packets Containing IPv4 Options (RFC 7126)"
    url: "https://www.rfc-editor.org/rfc/rfc7126.html"
  - title: "IPv6 Jumbograms (RFC 2675)"
    url: "https://www.rfc-editor.org/rfc/rfc2675.html"
translationKey: "network/ipv4-header-and-options"
---

As a packet crosses a network, the IP header tells routers **which version it uses, where it should go, and how many more hops it may travel**. The header also carries packet length, traffic-classification, and fragmentation information. IPv4 and IPv6 both provide best-effort datagram service, but their headers are not interchangeable.

IPv4 has a 20-byte base header and can grow to 60 bytes when options are present. IPv6 has a fixed 40-byte base header; extensions live in separate extension headers. Multi-byte values use network byte order, with the most significant byte transmitted first.

## Read an IPv4 header by asking a question

| Field | Question it answers | What to remember in a capture |
| --- | --- | --- |
| Version, IHL | Is this IPv4, and how long is its header? | IHL counts 4-byte units; the common value 5 means 20 bytes. |
| DS field | How is the packet marked for forwarding treatment? | The 6-bit DSCP is a policy label; 2 ECN bits carry congestion information. |
| Total Length | How large is the entire IPv4 datagram? | The 16-bit field includes header and payload, up to 65,535 bytes; every fragment has its own length. |
| Identification, Flags, Fragment Offset | Does this packet belong to a fragmented datagram? | Offset uses 8-byte units; interpret the ID with the flags and offset. |
| TTL | How many router hops may the packet still cross? | A router decrements TTL before forwarding; at zero it drops the packet and normally sends ICMP Time Exceeded. |
| Protocol | Which header follows IPv4 directly? | Examples include TCP, UDP, ICMP, or an encapsulated IP header; it is not a port. |
| Header Checksum | Are the IPv4 header bits internally consistent? | It covers only the header; routers update it after changing TTL. |
| Source, Destination | Which source and destination IP addresses are on this packet? | They usually stay the same across routers; NAT or a tunnel can change an outer header. |

IPv6 keeps Version, Traffic Class, Flow Label, Payload Length, Next Header, Hop Limit, and two 128-bit addresses in its base header. It has no IHL, Identification, or base-header checksum. `Next Header` begins an extension-header chain or identifies the next protocol directly; `Payload Length` counts everything after the base header, including extension headers. This is a 16-bit field, so its ordinary maximum is 65,535 bytes. A specialized case is a jumbogram: `Payload Length` is zero, and a Jumbo Payload option in Hop-by-Hop Options carries a 32-bit length greater than 65,535 bytes; such a packet cannot contain a Fragment header.

The `Flow Label` is 20 bits long. A source can give packets in the same flow the same label; a classifier can use `{Source Address, Destination Address, Flow Label}` to identify a flow without parsing as far as transport ports. A network may use this information when distributing packets, but routers are allowed to ignore the label. A value of zero means that the packet is unlabeled; it does not mean the packet is outside any flow, and it does not permit the network to reorder packets. A Flow Label does not reserve bandwidth, report congestion, or authenticate a packet.

## The IPv4 header checksum

The IPv4 checksum covers the **entire header**, including any options; the checksum field is set to zero while calculating it. Treat the header as a sequence of 16-bit words: add them with one's-complement arithmetic, wrap any carry back into the low bit, then invert the result. For example, `0x1234 + 0x5678 = 0x68AC`; inverting the bits gives `0x9753`. A real header has more words, but the same operation applies.

On receipt, the device adds the transmitted checksum as well. A valid header produces `0xFFFF` before inversion, equivalent to a zero verification result. This detects some bit errors; it is not a signature or message authentication code. It does not protect the payload or prove that the source address is genuine. Because a router changes TTL, it must update the IPv4 checksum at each forwarding hop.

IPv6 removes the base-header checksum so routers do not need to recalculate it at every hop. This does not eliminate data-integrity checks: TCP, UDP, ICMPv6, and higher-layer protection have their own checksum or integrity scope. When capturing at the sending host, a checksum displayed as “bad” can also mean the NIC had not performed checksum offload at the capture point.

## DSCP and ECN: two different ideas in one byte

The DS field contains 6 **DSCP** bits and 2 **ECN** bits. DSCP helps a network classifier select a **per-hop behavior (PHB)**: how a router treats a packet at that hop. CS0 is the default PHB. With Assured Forwarding, `AFxy` uses `x` to select one of four classes and `y` for drop precedence: `AF31` and `AF33` are both class 3, but during congestion `AF33` has a higher drop precedence than `AF31`. The actual assurance also depends on the resources allocated to the class, incoming load, and traffic conditioning at the network boundary. Expedited Forwarding (EF) is a building block for services with low delay, jitter, and loss; the network must configure a service rate and control the load to prevent its EF queue from becoming congested. Codepoints do not create their own queues or forwarding capacity. DSCP does not itself guarantee bandwidth, latency, or end-to-end priority: each network may queue, remark, or ignore the mark.

ECN lets a router report congestion by marking rather than only dropping a packet, when the transport and path support it. The two bits have four values: `00` is Not-ECT; `01` is ECT(1); `10` is ECT(0); and `11` is CE (Congestion Experienced). A router may change ECT to CE when it encounters congestion. The transport receives that signal and responds through its congestion-control mechanism.

For example, suppose a packet has DSCP CS0 (`000000`) and is marked ECT(0) (`10`). The combined bits are `00000010`. If an ECN-capable router encounters congestion, it changes the final two bits to CE, so the byte becomes `00000011`; the six DSCP bits remain CS0. The receiver passes the congestion signal to the transport, which responds. For TCP, the response and feedback format depend on which ECN variant was negotiated; AccECN is a separate feedback mechanism, not merely the act of setting two IP-header bits.

## IPv4 options in practice

Options make the header longer, increasing processing cost and making it more likely that a packet will not traverse every router or firewall like an ordinary packet. Ordinary applications should not rely on options to record or specify a route. Router Alert still serves protocols that specifically need routers to inspect a packet; use it only when the network design and devices along the path explicitly support it. A firewall should have a specific policy for each option type rather than assuming that every packet with options is either safe or should be dropped without considering the impact.

## Summary

- The IPv4 header is at least 20 bytes; the IPv6 base header is fixed at 40 bytes.
- TTL/Hop Limit bounds the hop count; Protocol/Next Header identifies the following header.
- DSCP is a policy label; ECN is a congestion signal interpreted by the transport.
- The IPv4 checksum covers only the header and changes when routers decrement TTL.
- IPv6 has no base-header checksum; other layers check data within their own scope. Its Flow Label identifies a flow, while Payload Length counts the bytes after the base header.
- IPv4 options are rarely suitable for ordinary applications and may be limited along a path.

## Check your understanding

**Does IPv4 Protocol contain a TCP port number?** No. It identifies the next header; ports are in the TCP/UDP header.

**Can the IPv4 header checksum detect every error or authenticate a source?** No. It is a simple error-detection checksum, not authentication.

**Does a high DSCP guarantee that a packet is prioritized?** No. The label matters only where network policy actually applies it.

**If a packet's DS field changes from `00000010` to `00000011`, which part changed?** The final two ECN bits changed from ECT(0) to CE; the six DSCP bits remain CS0. CE reports encountered congestion; it does not say that the packet was dropped.

**During congestion in AF class 3, do `AF31` and `AF33` differ?** They use the same forwarding class, but `AF33` has a higher drop precedence and is more likely to be discarded before `AF31`. This is a relative preference under congestion, not a promise that a specific packet will be dropped.

**Does an IPv6 Flow Label of zero mean the packet is not part of a flow, or that the network may reorder it?** No. It only means the source did not label it; packet-ordering rules do not depend on whether the Flow Label is zero.

**Does ECN `CE` mean that the packet was dropped?** No. `CE` marks congestion in the IP header; the transport can receive the signal and reduce its load.

## Further reading

IPv6 moves extensions out of the base header; see [IPv6 extension headers and Neighbor Discovery](/en/notes/network/ipv6-extension-headers-and-nd/).
