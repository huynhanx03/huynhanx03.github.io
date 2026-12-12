---
title: "UDP Checksums, the Pseudo-Header, and IPv6"
category: "Network"
tags: ["network", "udp", "checksum", "ipv6"]
description: "Follow how UDP checksums detect errors, why they include IP addresses, and the narrow IPv6 exceptions."
sources:
  - title: "User Datagram Protocol (RFC 768)"
    url: "https://www.rfc-editor.org/rfc/rfc768.html"
  - title: "Internet Protocol, Version 6 (IPv6) Specification (RFC 8200)"
    url: "https://www.rfc-editor.org/rfc/rfc8200.html"
  - title: "IPv6 Jumbograms (RFC 2675)"
    url: "https://www.rfc-editor.org/rfc/rfc2675.html"
  - title: "Requirements for Internet Hosts - Communication Layers (RFC 1122)"
    url: "https://www.rfc-editor.org/rfc/rfc1122.html"
  - title: "IPv6 and UDP Checksums for Tunneled Packets (RFC 6935)"
    url: "https://www.rfc-editor.org/rfc/rfc6935.html"
  - title: "Applicability Statement for IPv6 UDP Zero Checksums (RFC 6936)"
    url: "https://www.rfc-editor.org/rfc/rfc6936.html"
  - title: "IP/ICMP Translation Algorithm (RFC 7915)"
    url: "https://www.rfc-editor.org/rfc/rfc7915.html"
  - title: "Stateful NAT64 (RFC 6146)"
    url: "https://www.rfc-editor.org/rfc/rfc6146.html"
  - title: "The Effectiveness of Checksums for Embedded Control Networks (Maxino & Koopman, 2009)"
    url: "https://users.ece.cmu.edu/~koopman/pubs/maxino09_checksums.pdf"
updated: 2026-10-29
translationKey: "network/udp-checksum-and-ipv6"
---

A packet can reach the correct port and still contain corrupted data. The UDP checksum helps the receiver detect many accidental errors in the header and payload. To understand exactly what it can catch—and why some of its input comes from the IP header—we need to know which bytes it covers.

## What goes into the checksum?

The UDP checksum covers three parts: the IP pseudo-header, the UDP header, and the UDP payload. The pseudo-header is not sent as a separate header; sender and receiver both construct it from IP addresses and protocol information.

| IP version | Main pseudo-header fields | Purpose |
| --- | --- | --- |
| IPv4 | Source address, destination address, protocol number, and UDP length | Binds the checksum to this address pair and UDP datagram. |
| IPv6 | Source address, destination address, upper-layer packet length, and Next Header | Does the same for IPv6; UDP checksums are normally mandatory. |

The pseudo-header is not transmitted. For IPv4 it is 12 bytes; for IPv6 it is 40 bytes. It is temporary input that both endpoints construct so the check remains bound to the addresses and transport in use.

### Read the IPv6 pseudo-header when extension headers are present

The `Next Header` field in the pseudo-header must identify **UDP with value 17**. It does not necessarily match the `Next Header` field in the original IPv6 header: that header may point to an extension header, and each extension header may point to another until the chain reaches UDP. The checksum uses the final transport's protocol number, not the first extension header's number.

The IPv6 pseudo-header length is the length of the **UDP header plus UDP data**. It excludes extension headers between the IPv6 header and UDP. For ordinary UDP, this is also the UDP Length.

A jumbogram is an easy exception to misread: UDP Length on the wire is `0` when the UDP datagram is longer than `65,535` bytes, but the checksum still uses the actual UDP length, not zero. The receiver derives that length from the Jumbo Payload Length and subtracts any extension headers before UDP, as specified in [RFC 2675 §4](https://www.rfc-editor.org/rfc/rfc2675.html#section-4).

The calculation uses one's-complement arithmetic over 16-bit words. If the sum carries beyond 16 bits, the carry is wrapped around and added to the low bits; the sender then inverts every bit to produce the checksum. The receiver recalculates the sum including the received checksum; a valid result is all one's-complement bits set.

If the payload has an odd number of bytes, a virtual `0` byte is appended only for the calculation. That padding byte is not added to the actual UDP datagram. UDP Length remains the real length of the header plus payload, excluding the virtual byte.

### Why include a pseudo-header?

Suppose the UDP header and payload stay unchanged, but an error changes the destination IP from `192.0.2.10` to `192.0.2.11`. If the checksum covered only UDP bytes, the packet might be delivered to the wrong host while still appearing valid at the transport layer. Because the address is in the pseudo-header, the receiver uses the new address when recalculating; the result no longer matches and the datagram is discarded.

This detects errors; it is not encryption. An attacker can modify data and calculate a new checksum. The pseudo-header also does not prove that the source address is genuine; it only binds the checksum to the address reported by IP.

## Distinguish an omitted checksum from a checksum that equals zero

For UDP/IPv4, a checksum field of `0x0000` means the sender omitted the checksum. IPv4 hosts are required to enable checksums by default, and a receiver must discard a nonzero checksum if validation fails under [RFC 1122](https://www.rfc-editor.org/rfc/rfc1122.html).

A valid calculation can sometimes produce the checksum value `0x0000`. The sender encodes that value as `0xffff`, so the receiver does not confuse it with IPv4's special “checksum not calculated” marker.

For UDP/IPv6, a checksum is normally mandatory. Some tunnels may use a zero checksum under the narrow exception in [RFC 6935](https://www.rfc-editor.org/rfc/rfc6935.html) and the applicability conditions in [RFC 6936](https://www.rfc-editor.org/rfc/rfc6936.html). This is not a general application setting: the tunnel must be designed and configured at both ends, middleboxes along the path must support it, receivers still discard zero checksums by default, and the protocol needs suitable path checks and protection. If the outer UDP checksum is absent, the tunnel must know which other layer verifies the inner packet; a zero checksum by itself detects no corruption.

## When a NAT or translator changes an address

Because the checksum includes IP addresses, a NAT that changes a source or destination address usually must update the UDP checksum. Changing a port also changes the checksum because ports are in the UDP header. A device can update the value incrementally rather than summing the whole payload again, but the final result must match a checksum calculated over the new packet.

IPv4 permits a zero UDP checksum, while ordinary UDP/IPv6 requires one. An IPv4-to-IPv6 translator therefore cannot preserve an unfragmented datagram's zero checksum: it must calculate a new IPv6 checksum or discard the datagram. For a fragmented IPv4 datagram with a zero checksum, a stateless translator does not have the full payload needed for the calculation. [RFC 7915 §4.5](https://www.rfc-editor.org/rfc/rfc7915.html#section-4.5) says the translator should drop the **first fragment** in this case and generate a management event; a stateful NAT64 can retain state, reassemble the datagram, and calculate the checksum under [RFC 6146](https://www.rfc-editor.org/rfc/rfc6146.html).

## Choose a checksum for the error model and cost

A checksum retains only a finite amount of information about a message, so different messages can sometimes have the same checksum. With a simple illustrative byte sum, `0x01 + 0x02 = 0x03` and `0x00 + 0x03 = 0x03`: the data changed, but the sum did not. This shows a collision in a simple sum; it is **not how UDP computes its checksum**. UDP uses one's-complement addition over 16-bit words and also includes the pseudo-header.

Checksum families trade error detection against computation:

| Checksum family | What to consider |
| --- | --- |
| Simple addition / one's-complement | Cheap, useful when computation is severely constrained, but some error patterns leave the result unchanged. |
| Fletcher | Maintains multiple related sums; the source study treats it as an intermediate cost/effectiveness choice under the error models it evaluated. |
| CRC | Uses polynomial operations rather than ordinary addition. A well-chosen CRC can detect more error patterns over a specified message length, usually at greater computational cost; both the width and polynomial matter. |

It is not safe to assume that every `k`-bit checksum misses errors with probability exactly `1/2^k`. Results depend on the algorithm, codeword length, data contents, and error model—for example, independent bit flips versus burst errors. [Maxino and Koopman](https://users.ece.cmu.edu/~koopman/pubs/maxino09_checksums.pdf) compare XOR, two's-complement addition, one's-complement addition, Fletcher, Adler, and CRC using specific data and fault models. Their conclusions for embedded control networks are scoped to that study, not a universal ranking for every workload. When designing a protocol, state the errors it must tolerate, message lengths, CPU budget, and polynomial choice; when using standardized UDP/TCP, keep the checksum the protocol specifies instead of replacing it yourself.

## A checksum is not a security boundary

The Internet checksum detects many accidental transmission errors, but collisions are possible. It does not authenticate a sender or protect against intentional modification. When an application needs integrity or peer identity against an attacker, it needs a MAC, TLS, DTLS, IPsec, or another security mechanism appropriate to the protocol.

Checksum offload can also make a packet capture on the sending host misleading: the operating system may give a packet to the NIC before the NIC fills in the final checksum. A host capture may then mark the checksum invalid even though the frame leaving the NIC has the correct value. Compare a capture at the receiver or check offload settings before concluding that the packet on the wire was corrupted.

## Summary

- The UDP checksum covers the IP pseudo-header, UDP header, and payload.
- The pseudo-header binds the checksum to source/destination addresses and the protocol; it is not extra transmitted data.
- A virtual zero byte is used only when the payload has an odd number of bytes.
- A zero UDP/IPv4 checksum means none was calculated; a calculated zero is sent as `0xffff`.
- UDP/IPv6 normally requires a checksum; zero is allowed only for conditional tunnel exceptions.
- NATs and translators must update the checksum when they change an address or port.
- Error detection depends on the algorithm, data, length, and fault model; a checksum does not automatically have collision probability `1/2^k`.
- A checksum detects transmission errors; it does not authenticate a sender or stop an attacker.

## Check your understanding

**A NAT changes the destination port but keeps the original UDP checksum. Why might the receiver discard the datagram?** The destination port is in the UDP header covered by the checksum. If the NAT does not update the checksum, the receiver's calculation will not match.

**Does a 16-bit checksum always have a `1/65,536` chance of missing an error?** No. The probability also depends on the algorithm, message length, data, and error model. `1/2^k` is an intuition for some random models, not a universal guarantee.

**A translator sees a fragmented UDP/IPv4 datagram with a zero checksum. Why is it difficult for a stateless translator to convert it to UDP/IPv6?** The IPv6 checksum needs the complete pseudo-header, UDP header, and payload, but a fragment does not contain the entire datagram. RFC 7915 specifies special handling: a stateless translator drops the first fragment and logs a management event; a stateful translator can reassemble the datagram and calculate a new checksum.

**If a UDP/IPv6 tunnel is allowed to omit its checksum, can every IPv6 application do the same?** No. The exception applies only to qualifying tunnels with endpoint and middlebox support and appropriate configuration; ordinary receivers still discard zero checksums.

## Read next

See [UDP-Lite and Partial Checksum Coverage](/en/notes/network/udp-lite-partial-checksum/) to compare a checksum over the whole datagram with a transport that permits a limited checked region.
