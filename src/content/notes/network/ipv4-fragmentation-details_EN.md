---
title: "IPv4 Fragmentation: ID, Offset, and Reassembly"
category: "Network"
tags: ["network", "ipv4", "fragmentation", "mtu"]
description: "Calculate fragment offsets, read DF/MF, and understand how a destination reassembles an IPv4 datagram."
updated: 2026-10-28
sources:
  - title: "Internet Protocol (RFC 791)"
    url: "https://www.rfc-editor.org/rfc/rfc791.html"
  - title: "Updated Specification of the IPv4 ID Field (RFC 6864)"
    url: "https://www.rfc-editor.org/rfc/rfc6864.html"
  - title: "Path MTU Discovery (RFC 1191)"
    url: "https://www.rfc-editor.org/rfc/rfc1191.html"
  - title: "Internet Protocol, Version 6 (IPv6) Specification (RFC 8200)"
    url: "https://www.rfc-editor.org/rfc/rfc8200.html"
  - title: "IP Fragmentation Considered Fragile (RFC 8900)"
    url: "https://www.rfc-editor.org/rfc/rfc8900.html"
translationKey: "network/ipv4-fragmentation-details"
---

IPv4 fragmentation splits a large datagram into smaller datagrams so each fragment fits the next link's MTU. A router may fragment only when **DF (Don't Fragment) = 0**. Each fragment has its own IPv4 header; the destination reassembles the data before passing it to the upper-layer protocol.

## Read DF, MF, and Fragment Offset

- **DF = 1:** do not fragment. If the datagram is too large for the outgoing link, the router discards it and normally sends ICMP Destination Unreachable, code Fragmentation Needed.
- **MF = 1:** another fragment follows; the final fragment has MF = 0.
- **Fragment Offset:** the byte position of the fragment's first payload byte in the original datagram, measured in units of 8 bytes. Every fragment except the last must therefore carry a payload whose length is a multiple of 8.
- **Total Length:** the length of this specific fragment, including its own IP header and payload portion.

### Calculate each fragment

Suppose a datagram has no IPv4 options, its original payload is 4,000 bytes, and the MTU is 1,500 bytes. The 20-byte header leaves at most 1,480 payload bytes per fragment; `1,480` is already divisible by 8. The result is:

| Fragment | Original payload bytes | Header offset | Fragment payload | Total Length | MF |
| --- | ---: | ---: | ---: | ---: | ---: |
| 1 | 0–1,479 | 0 | 1,480 | 1,500 | 1 |
| 2 | 1,480–2,959 | 185 | 1,480 | 1,500 | 1 |
| 3 | 2,960–3,999 | 370 | 1,040 | 1,060 | 0 |

The second fragment's offset is `1,480 / 8 = 185`; the third is `2,960 / 8 = 370`. Fragments of one datagram share source, destination, protocol, and Identification. Each fragment has a different header checksum because Total Length, flags, and offset can differ.

## When does Identification matter?

Identification helps the destination group fragments from one datagram. Under RFC 6864, do not assume that every IPv4 packet has a unique ID: an **atomic datagram** with `DF=1`, `MF=0`, and `offset=0` needs no ID for reassembly, so its ID can be arbitrary. The ID matters for fragmentation with non-atomic datagrams; the source must avoid reusing it while old fragments may still exist for the same source/destination/protocol tuple.

Therefore, when reading a capture, do not conclude that two packets are fragments only because their IDs match. Check MF and offset: a later fragment has a nonzero offset, while the first has MF=1. The destination buffers the pieces until they can be reassembled, even when they arrive out of order.

## Reassembly and operational cost

Routers normally forward fragments as separate IP packets; the destination holds buffers until it has enough bytes to reconstruct the datagram. If a fragment is lost, reassembly cannot finish and the buffer is discarded after a timeout; IP does not retransmit the missing fragment. TCP or an application may need to send the data again at a higher layer.

Fragmentation increases packet count, state, and complexity for firewalls, NAT, load balancers, and observability systems. A later fragment may not contain the original TCP/UDP header, so devices filtering by port must handle fragments consistently. Networks therefore usually prefer Path MTU Discovery/PLPMTUD and suitable packet sizing over relying on fragmentation.

## Summary

- DF=1 forbids fragmentation; DF=0 permits it when the next link needs smaller packets.
- MF says more fragments follow; the offset uses 8-byte blocks.
- Every fragment has its own Total Length and header checksum; ID associates it with the original datagram.
- IPv4 ID need not be unique for atomic datagrams; it must remain safe for reassembly when fragmentation is possible.
- The destination reassembles the datagram; losing one fragment usually loses the whole datagram.
- PMTUD/PLPMTUD helps avoid unintended fragmentation.

## Check your understanding

**Original payload is 2,000 bytes; MTU is 1,500; header is 20 bytes. What is the second fragment's offset?** The first carries at most 1,480 bytes, so the offset is `1,480 / 8 = 185`.

**Does DF=1 mean a router can still split an oversized packet?** No. The router must preserve DF and report an appropriate error; the sender must reduce the size.

**Do two packets with the same ID definitely belong to the same datagram?** No. First establish that they are non-atomic fragments and share source, destination, and protocol.

## Further reading

IPv6 puts fragmentation at the sender and uses a Fragment extension header; see [IPv6 extension headers](/en/notes/network/ipv6-extension-headers-and-nd/).
