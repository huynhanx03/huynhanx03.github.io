---
title: "UDP Datagram Size, Fragmentation, and Truncation"
category: "Network"
tags: ["network", "udp", "fragmentation", "mtu"]
description: "Calculate payload size from the MTU, follow IP reassembly, and choose a suitable Path MTU discovery method for UDP."
sources:
  - title: "UDP Usage Guidelines (RFC 8085)"
    url: "https://www.rfc-editor.org/rfc/rfc8085.html"
  - title: "IPv4 (RFC 791)"
    url: "https://www.rfc-editor.org/rfc/rfc791.html"
  - title: "IPv6 Specification (RFC 8200)"
    url: "https://www.rfc-editor.org/rfc/rfc8200.html"
  - title: "Path MTU Discovery (RFC 1191)"
    url: "https://www.rfc-editor.org/rfc/rfc1191.html"
  - title: "Packetization Layer Path MTU Discovery for Datagram Transports (RFC 8899)"
    url: "https://www.rfc-editor.org/rfc/rfc8899.html"
  - title: "Transport Options for UDP (RFC 9868)"
    url: "https://www.rfc-editor.org/rfc/rfc9868.html"
  - title: "DPLPMTUD for UDP Options (RFC 9869)"
    url: "https://www.rfc-editor.org/rfc/rfc9869.html"
  - title: "IP Fragmentation Considered Fragile (RFC 8900)"
    url: "https://www.rfc-editor.org/rfc/rfc8900.html"
  - title: "udp(7) - Linux manual page"
    url: "https://man7.org/linux/man-pages/man7/udp.7.html"
  - title: "recvmsg(2) - Linux manual page"
    url: "https://man7.org/linux/man-pages/man2/recvmsg.2.html"
updated: 2026-10-29
translationKey: "network/udp-fragmentation-path-mtu"
---

UDP sends messages as datagrams, while IP must fit each datagram into packets the path can carry. If an IP packet exceeds a link's MTU, it may be fragmented or discarded with an error. This creates a trade-off: one application `send` is still one message, but a large message may require several IP packets and is delivered only if all required fragments reach the destination.

## Calculate a payload that fits one link

Assume an MTU of 1,500 bytes, no IPv4 options, and an 8-byte UDP header:

```text
1500  link MTU
- 20  basic IPv4 header
-  8  UDP header
-----
1472  maximum UDP payload in one unfragmented IPv4 packet
```

If the application sends a 1,473-byte payload, the IPv4 packet totals `20 + 8 + 1473 = 1501` bytes. With IPv4 and DF=0, the host or a router may fragment it; with DF=1, a router must not split it and normally reports ICMP Fragmentation Needed. An IPv6 transit router does not fragment; the IPv6 sender must choose a suitable size or fragment at the source under IPv6 rules.

The 1,472 figure is valid only for an MTU of 1,500 and a basic IPv4 header. IPv4 options, IPv6 extension headers, tunnels, VPNs, PPPoE, or a lower-MTU path reduce the payload. The Path MTU is the limit of the whole path, not just the MTU on the network card next to the application.

## Follow one datagram split into three fragments

Suppose the UDP payload is 2,992 bytes. Adding the 8-byte UDP header gives an original IP payload of 3,000 bytes; with a 20-byte IPv4 header, the datagram is 3,020 bytes. On an MTU of 1,500, each fragment can carry at most 1,480 bytes of IP payload because it needs its own 20-byte header:

| Fragment | Offset (8-byte units) | IP payload | Total Length | MF |
| --- | ---: | ---: | ---: | ---: |
| 1 | 0 | 1,480 bytes: 8-byte UDP header + 1,472 data bytes | 1,500 | 1 |
| 2 | 185 | 1,480 bytes | 1,500 | 1 |
| 3 | 370 | 40 bytes | 60 | 0 |

The second fragment begins at byte `1,480` of the original IP payload, so its recorded offset is `1,480 / 8 = 185`. The final fragment carries the remaining 40 bytes. The three fragments send 3,060 bytes instead of 3,020 because two new IPv4 headers add 40 bytes.

Each fragment is a separate IP packet. IPv4 Identification, source/destination, and protocol help associate fragments with the same datagram. MF says another fragment follows; the offset marks the data's position in the original packet. The first fragment contains the UDP header and port. Later fragments do not, so firewalls and NATs that filter by port must retain state or handle fragments consistently; looking only at a later fragment cannot identify its UDP flow.

## Fragments still need a next-hop MAC address

A fragment is an IP packet, but Ethernet needs a destination MAC to send its frame over the current link. Routing decides whether the destination is on-link or must go through a gateway; ARP (IPv4) or Neighbor Discovery (IPv6) resolves the MAC of the **next hop**, which is not necessarily the final server.

Suppose `192.0.2.10` sends a UDP datagram to `198.51.100.20`, and its route selects gateway `192.0.2.1`. If the datagram is split into three IPv4 fragments but the neighbor cache has no mapping for the gateway, the host needs to ARP for `192.0.2.1`. The fragments' IP destination remains `198.51.100.20`; the frame on the first link uses the gateway's MAC. A router then handles each IP fragment and creates a new frame for the next link. The host does not ARP directly for an off-subnet server.

While neighbor resolution is pending, the OS may hold packets in a queue; queue limits, retries, and drop timing depend on the implementation. A queue waiting for a MAC is not IP reassembly: reassembly at the destination needs all fragments and combines them by offset. See also [ARP and Neighbor Discovery](/en/notes/network/arp-and-neighbor-discovery/).

**Check yourself:** the route from `192.0.2.10` to `198.51.100.20` uses `192.0.2.1`, but the cache is empty. Which address does the host query with ARP? **`192.0.2.1`, the next-hop gateway.** The final IP destination stays the same; the gateway MAC is used only on the first link.

## Reassembly needs every fragment and buffer space

Routers normally forward fragments separately rather than reassembling them along the path. The destination holds buffers and reassembles the pieces by offset; they may arrive out of order. If even one fragment is missing, the datagram cannot be delivered to UDP and is discarded when its reassembly lifetime expires. IP does not retransmit a lost fragment by itself.

Reassembly consumes memory and state. Incomplete fragments retain buffers until timeout, so limits on datagram size, concurrent reassemblies, and retention time help protect a system. An implementation may send ICMP Time Exceeded Code 1 on timeout under some conditions, but applications must not assume they will always receive a notification.

Fragments also increase the amount of state a firewall and receiver must process. The first packet has the transport header, but later fragments do not; a stateless filter may see each piece as a separate packet and miss a policy that must apply to the whole datagram. Waiting for a fragment that never arrives can consume memory; overlapping fragments or inconsistent headers can make devices along the path interpret the packet differently. RFC 8200 requires an IPv6 receiver to discard a datagram with overlapping fragments and requires the first fragment to contain the full header chain through the upper-layer header. This is why limiting reassembly and avoiding dependence on IP fragmentation are practical protections, not just a way to save a few headers.

## PMTUD: learn the path's limit from its feedback

Classical Path MTU Discovery sends a packet large enough to test the path but prevents routers from fragmenting it. If a router finds a smaller MTU, it sends ICMP Fragmentation Needed for IPv4 or Packet Too Big for IPv6. The IP stack may update a destination-specific MTU cache; an API may report an error such as “message too long” or expose path information, depending on the OS.

Errors can arrive asynchronously. An application may send several datagrams and exit before ICMP returns; a server may also continue running when an error from an earlier send arrives. If a firewall blocks required ICMP, large packets are discarded without the sender learning why: this is a PMTU black hole. A successful `send()` is not proof that a packet fits the entire path.

**DPLPMTUD** tests packet sizes at the packetization layer using probes and end-to-end confirmation; it does not depend entirely on ICMP. [RFC 8899](https://www.rfc-editor.org/rfc/rfc8899.html) applies to datagram transports and updates the UDP guidelines in RFC 8085. Base UDP has no ACK, so an application needs a response that confirms the probe. Sending a large probe without a way to know whether the receiver got it cannot distinguish an oversized packet from ordinary packet loss.

A newer update is [UDP Options](https://www.rfc-editor.org/rfc/rfc9868.html) and [DPLPMTUD for UDP Options](https://www.rfc-editor.org/rfc/rfc9869.html), standardized in 2025. When both endpoints support them, Request/Response options can confirm probes and help an application find its Maximum Packet Size; this extension is not available on every host or middlebox. State the needed support and fallback in the design instead of assuming every path understands UDP Options.

## A theoretical maximum is not a payload to send

Without options, the theoretical IPv4 UDP payload limit is 65,507 bytes (`65,535 - 20 - 8`). With IPv6 extension headers absent and no jumbogram, the theoretical figure is 65,527 bytes (`65,535 - 8`). These are length-field limits, not safe Internet message sizes. Such a datagram usually needs fragmentation, may be discarded by firewalls or middleboxes, and is lost as a whole if any fragment goes missing.

RFC 8085 advises applications to use MTU information supplied by IP or implement PMTUD; RFC 8900 explains why IP fragmentation makes Internet communication fragile and recommends that new protocols not depend on it. If a logical message is large, the application can split it into smaller datagrams with a message ID, sequence number, length, and reassembly limits; it must separately handle duplicates, missing pieces, timeouts, memory caps, and authentication.

## Truncation differs from a full receive queue

If the receive buffer is smaller than a datagram, one receive call may return its beginning and mark truncation. On Linux, `udp(7)` and `recvmsg(2)` describe the `MSG_TRUNC` flag; other APIs can represent this differently. The application must check the return value and flags instead of parsing a truncated message as complete. The remainder is usually discarded with that receive, not returned on the next read.

If the kernel receive queue is full, a packet is commonly dropped before the application calls receive. A larger buffer can absorb a short burst, but it does not fix a sustained input rate higher than the processing rate; the application protocol needs queue limits, drop measurements, and a congestion response.

## Summary

- The MTU applies to the whole IP packet; subtract IP, UDP, extension, and tunnel headers to get the payload.
- An IP-fragmented UDP datagram is delivered only after the destination reassembles every fragment.
- Later fragments have no UDP port; losing one fragment usually loses the entire datagram.
- Fragment state can be abused to consume resources or make filtering policies differ among devices.
- Classical PMTUD uses ICMP; DPLPMTUD confirms packetization-layer probes so it does not depend entirely on ICMP.
- RFC 9868/9869 add UDP Options and DPLPMTUD for endpoints that support them; this is not a universal default feature.
- A length-field maximum is not an Internet-safe payload; truncation and receive-queue drops are different failures.

## Check your understanding

**A 1,473-byte UDP payload travels over IPv4 with an MTU of 1,500 and no options. Why might it need fragmentation even though the application sent fewer than 1,500 bytes?** The packet also has a 20-byte IPv4 header and an 8-byte UDP header: `1,473 + 20 + 8 = 1,501` bytes.

**One fragment in a set of three is lost, but the other two arrive. Does UDP return those two data pieces to the application?** No. The destination lacks a complete datagram to pass to UDP; it discards the reassembly after timeout.

**A UDP application sends a 1,400-byte probe but waits for no response. Can it know that the probe succeeded end to end?** No. UDP has no built-in ACK; the application needs end-to-end confirmation or an equivalent mechanism to distinguish success from loss.

## Further reading

See [IPv4 Fragmentation: ID, Offset, and Reassembly](/en/notes/network/ipv4-fragmentation-details/) to calculate DF/MF flags and offsets and understand how IPv4 fragments are identified.
