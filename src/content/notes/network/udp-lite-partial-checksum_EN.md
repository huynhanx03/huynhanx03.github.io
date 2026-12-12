---
title: "UDP-Lite and Partial Checksum Coverage"
category: "Network"
tags: ["network", "udp", "checksum", "transport"]
description: "Follow the error-sensitive and error-tolerant regions in UDP-Lite, and learn when this technique can help."
sources:
  - title: "The Lightweight User Datagram Protocol (UDP-Lite, RFC 3828)"
    url: "https://www.rfc-editor.org/rfc/rfc3828.html"
  - title: "Transport Options for UDP (RFC 9868)"
    url: "https://www.rfc-editor.org/rfc/rfc9868.html"
updated: 2026-10-28
translationKey: "network/udp-lite-partial-checksum"
---

With ordinary UDP, the checksum covers the entire datagram, or in some IPv4 cases it may be omitted. Some applications would rather receive a still-useful message with errors in part of its payload than discard the whole message. UDP-Lite lets an application choose the boundary between the region that must be checked and the region whose errors the application can handle itself.

This is a separate transport, not an automatically compatible mode of a UDP socket.

## The Checksum Coverage field changes how to read the header

UDP-Lite keeps an 8-byte header and the two UDP-like ports, but replaces the **Length** field with **Checksum Coverage**. IP supplies the total packet length; this field says how many bytes, starting at the beginning of the UDP-Lite header, the checksum covers.

| Checksum Coverage | Bytes protected by the checksum |
| ---: | --- |
| `0` | The entire UDP-Lite datagram. This value means full coverage. |
| `1` through `7` | Invalid; a receiver must discard the packet because the 8-byte header must always be protected. |
| `8` | Only the UDP-Lite header; the payload is outside checksum coverage. |
| `9` through the packet length | The header and that many initial payload bytes; the remaining tail is outside coverage. |
| Greater than the IP payload length | Invalid; the receiver discards the packet. |

The checksum still includes an IP-address pseudo-header. If the calculated checksum is `0x0000`, the transmitted value is `0xffff`; UDP-Lite does not use zero to mean “checksum omitted.” Even when an application wants no payload protection, the minimum coverage is 8 so the header, ports, and coverage field are protected.

## Follow a datagram with an error-tolerant region

Suppose a 1,000-byte media datagram contains an 8-byte UDP-Lite header, 112 initial payload bytes with a timestamp, frame type, and control data, and 880 later media-sample bytes that a codec can conceal if corrupted. The sender sets coverage to `120`:

```text
8-byte header + first 112 payload bytes = 120 bytes protected by the checksum
last 880 payload bytes = not protected by the UDP-Lite checksum
```

If a bit error occurs in the first 120 bytes, the checksum fails and the receiver discards the datagram. If an error occurs only in the last 880 bytes, the UDP-Lite checksum can still validate and the packet can reach the application. The codec may conceal some damage or discard the frame; UDP-Lite does not understand which content matters and does not repair the data.

The receiver needs a matching policy. Its API should tell the application the actual coverage or allow the application to reject packets protected below its minimum. A sender cannot assume that the receiver wants potentially damaged bytes just because the sender chose low coverage.

## Why a partial checksum is not enough

Ethernet and many other links commonly use a CRC to discard damaged frames before IP sees them. If every link along a path drops any damaged frame, corrupted data never reaches UDP-Lite; lower coverage then provides no benefit over UDP. UDP-Lite is most useful on a path whose link supports partial error detection, allowing errors in the insensitive region to continue while protecting the sensitive region. The link must still protect the IP header and the region that needs checking.

The application must understand how its codec or payload format responds to errors. It cannot assume that bytes outside coverage are correct; the checksum does not protect them. Do not put control fields, lengths, offsets, or authentication data in the unprotected region unless another mechanism covers them.

A partial checksum can also conflict with cryptographic integrity that covers the full payload: if the link changes a byte protected by a MAC or AEAD, the security check fails. Encryption often amplifies bit-error effects as well. Use UDP-Lite only when the encoding, codec, and security protections are designed to tolerate the errors the application permits.

## Why not send UDP-Lite to an ordinary UDP server?

UDP-Lite uses IP protocol number / IPv6 Next Header `136`; ordinary UDP uses `17`. It still uses port numbers, but IP identifies the transport before the socket looks up a port. Firewalls, NATs, and socket APIs therefore need UDP-Lite support; a process bound only to UDP port `5000` does not automatically receive UDP-Lite sent to that port.

The API must let the sender choose coverage and let the receiver inspect or restrict acceptable coverage. Socket options differ between Linux and BSD, so specific API names should not be treated as portable. UDP Options in RFC 9868 are also not UDP-Lite: that extension continues to use UDP's protocol number, while UDP-Lite replaces the meaning of its Length field with Checksum Coverage.

## Summary

- UDP-Lite has an 8-byte header: two ports, Checksum Coverage, and a checksum.
- Coverage `0` protects the whole datagram; values of `8` or more specify the initial bytes covered.
- The header is always protected; coverage `1–7` or greater than the IP payload length is invalid.
- Payload outside coverage may reach the application with bit errors; UDP-Lite does not repair it.
- To be useful, the path needs links that can forward partial errors; if links discard every damaged frame, UDP-Lite offers little difference from UDP.
- UDP-Lite uses protocol number `136`, so endpoints, APIs, and middleboxes need separate support.

## Check your understanding

**Does coverage `8` mean the application receives a packet with no checksum?** No. The checksum still protects the 8-byte UDP-Lite header and pseudo-header; only the payload is outside coverage.

**A codec can conceal errors in the tail, but an Ethernet link discards a frame as soon as its CRC detects an error. Can UDP-Lite get that packet to the codec?** No. The link discarded it before UDP-Lite could process it; a link that allows errors in the insensitive region to continue is needed.

**Coverage is `1,200` but the IP payload is only `1,000` bytes. What does the receiver do?** It discards the packet; coverage cannot exceed the actual IP payload length.

## Further reading

For ordinary UDP, an enabled checksum covers the whole datagram; see [UDP Checksums, the Pseudo-Header, and IPv6](/en/notes/network/udp-checksum-and-ipv6/).
