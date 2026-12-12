---
title: "TCP sequence space, header fields, and connection options"
category: "Network"
tags: ["network", "tcp", "sequence number", "mss"]
description: "Read sequence and ACK numbers by byte, inspect the TCP header, and understand MSS, Window Scale, SACK, and Timestamps."
sources:
  - title: "Transmission Control Protocol (TCP) (RFC 9293)"
    url: "https://www.rfc-editor.org/rfc/rfc9293.html"
  - title: "TCP Selective Acknowledgment Options (RFC 2018)"
    url: "https://www.rfc-editor.org/rfc/rfc2018.html"
  - title: "TCP Extensions for High Performance (RFC 7323)"
    url: "https://www.rfc-editor.org/rfc/rfc7323.html"
  - title: "The Addition of Explicit Congestion Notification (ECN) to IP (RFC 3168)"
    url: "https://www.rfc-editor.org/rfc/rfc3168.html"
  - title: "Linux TCP socket options (tcp(7))"
    url: "https://man7.org/linux/man-pages/man7/tcp.7.html"
updated: 2026-10-30
translationKey: "network/tcp-sequence-numbers-and-options"
---

A TCP capture often shows fields such as `Seq`, `Ack`, `Win`, flags, and options. These are not packet counters. TCP uses sequence space to mark each byte in each direction, while the remaining fields describe endpoint state and receive capability.

## Count sequence and ACK values by byte

Suppose A opens a connection with ISN 1000. The SYN consumes one sequence number, so A's first data byte has sequence 1001. If A sends 500 bytes from 1001 through 1500, the next byte is 1501. An ACK 1501 from B means B has received every byte before 1501 continuously and is waiting for that byte. SYN and FIN each consume one position; a pure ACK consumes none.

The two directions have independent sequence spaces. A segment may carry data from A to B and at the same time carry the ACK and receive window B advertises for traffic from B to A. Do not read Ack as “the packet number this Seq answers”; it is the next byte the other endpoint wants.

A sequence number is an unsigned 32-bit value and wraps modulo `2^32`. TCP uses receive windows, connection state, and ISN generation to distinguish current data from old data; comparisons must account for the circular sequence space rather than treating it as an endlessly increasing integer.

## Four values identify a connection

The TCP segment is carried in the IP payload. IPv4 Protocol or the upper-layer Next Header value identifies TCP with value 6. If IPv6 extension headers are present, the base header's Next Header points to the next extension header rather than directly to TCP. The TCP header has a 16-bit source port and a 16-bit destination port. Combined with the source and destination IP addresses, they form the 4-tuple:

| Component | Example |
| --- | --- |
| Source IP and port | `192.0.2.10:53000` |
| Destination IP and port | `198.51.100.20:443` |

A server can serve many clients on port 443 at once because each client has a different source address or port. The 4-tuple demultiplexes connections; it does not authenticate the sender. Authentication requires a mechanism such as TLS or application-layer authentication.

## Fields in the TCP header

The basic header is 20 bytes long. Data Offset measures header length in 32-bit words; the minimum header is 5 words. Options and padding can increase it to at most 60 bytes.

| Field | Size | How to read it |
| --- | ---: | --- |
| Source/Destination Port | 16 bits each | Selects the application endpoint at each side. |
| Sequence Number | 32 bits | Sequence of the first data byte in the segment; SYN/FIN also consume sequence space. |
| Acknowledgment Number | 32 bits | The next byte expected by the ACK sender; meaningful only when the ACK flag is set. |
| Data Offset | 4 bits | TCP header length in 32-bit words. |
| Reserved | 4 bits | Reserved for future use; a sender sets these bits to zero. A receiver ignores unsupported uses. |
| Control bits | 8 bits | SYN, ACK, FIN, RST, PSH, URG, ECE, and CWR. |
| Window | 16 bits | In a synchronized connection, the bytes the receiver advertises it can accept starting at the ACK number, before window scaling. |
| Checksum | 16 bits | Covers the TCP header, data, and IP pseudo-header. |
| Urgent Pointer | 16 bits | Meaningful when URG is set; add it to `SEG.SEQ` to find the sequence number immediately after urgent data. |
| Options + padding | Variable | Negotiates capabilities/limits; padding aligns the header to a 32-bit boundary. |

Data Offset, Reserved, and Control bits occupy the 16 bits after the Acknowledgment Number: `4 + 4 + 8`. If Data Offset is 7, the header is `7 × 4 = 28` bytes; compared with the 20-byte base header, 8 bytes remain for options and padding. Data begins at byte 28. This is how to read Data Offset in a capture: it counts the entire header, not only the options.

### The checksum covers data and IP context

Before calculating the checksum, the sender sets the Checksum field to zero, adds 16-bit words from the TCP header and data together with an **IP pseudo-header** using one's-complement addition, then stores the one's complement of that sum. The pseudo-header contains the source and destination IP addresses, the protocol/Next Header value, and the TCP segment length. For IPv6, the pseudo-header's Next Header identifies the upper-layer protocol — TCP is value 6 — even when extension headers sit between the base IPv6 header and TCP. The pseudo-header participates in the calculation but is not transmitted as part of the TCP header. If the total byte count is odd, a zero byte is added at the end for 16-bit alignment; that padding byte is not sent on the wire.

Including this pseudo-header also helps the receiver detect a segment associated with the wrong address or protocol context. It is not encryption or authentication: a party that deliberately changes a packet can recalculate the checksum. [RFC 9293 §3.1](https://www.rfc-editor.org/rfc/rfc9293.html#section-3.1) makes the checksum mandatory: the sender MUST generate it and the receiver MUST check it.

### Flags describe transport state, not application messages

- **SYN** synchronizes sequence space when a connection begins.
- **ACK** makes the Acknowledgment Number valid; most segments have ACK after the handshake.
- **FIN** says one side has no more bytes to send; it does not close the reverse direction.
- **RST** aborts or refuses a connection under conditions consistent with TCP state.
- **PSH** is a hint to deliver data to the application promptly; do not use it as a message boundary.
- **URG** says the Urgent Pointer must be interpreted.
- **ECE/CWR** carry ECN congestion information; their meaning depends on handshake state and current ECN rules.

### URG marks a range in the byte stream

When `URG=1`, the receiver computes the end of the urgent region as `SEG.SEQ + Urgent Pointer`. Suppose a segment's payload occupies `[5001,5005)` and its Urgent Pointer is 2. The mark is 5003, so the region marked urgent ends before byte 5003 and covers `[5001,5003)`. These bytes remain in the same sequence space, are acknowledged in order, and obey flow control like other bytes; URG does not create a separate channel that can jump ahead of normal data.

The socket API may let an application receive an urgent notification separately (`MSG_OOB`) or read the data inline (`SO_OOBINLINE`). How a mark is reported and data retrieved depends on the operating system. On Linux, the TCP API supports one urgent byte at a time, and newer urgent data can cause earlier urgent data to be inserted into the ordinary stream. When reading a Linux capture, distinguish the RFC pointer meaning from how the socket API maps that pointer to an application notification; `tcp(7)` describes the relevant options.

[RFC 9293 §3.8.5](https://www.rfc-editor.org/rfc/rfc9293.html#section-3.8.5) requires TCP stacks to keep supporting URG but recommends that new applications not use the urgent mechanism because implementations and middleboxes handle it differently. If a protocol needs message priority, define framing and priority policy at the application layer instead of expecting URG to create a separate data path.

## TCP options change limits and interpretation

| Option | When it appears and what it means |
| --- | --- |
| **MSS** | Each side usually sends it in a SYN to advertise the maximum amount of TCP data it is willing to receive in one segment. It excludes IP/TCP headers. |
| **Window Scale** | Sent in SYN. Both sides must send the option for scaling to be enabled; each direction's shift applies to its receive window, not the congestion window. |
| **SACK-Permitted / SACK** | SACK-Permitted in SYN enables SACK after the handshake. SACK blocks describe byte ranges received out of order; the cumulative ACK still confirms continuous data. |
| **Timestamps** | If both sides negotiate them in SYN, timestamps can support RTT measurement and PAWS, which detects old segments after sequence space wraps. They are not synchronized wall clocks. |

Options have a total header-length limit. A segment therefore cannot carry arbitrarily many options at any size; TCP must fit the options and data within that shared limit.

Not every segment carries application data. A SYN, FIN, pure ACK, or some window updates may contain only a TCP header and options. Counting packets therefore does not directly tell you how many application messages were sent or how many times the application called `write()`.

## MSS is not MTU

**MTU** limits packet size at a particular layer or link; **MSS** limits the TCP data an endpoint is willing to receive in a segment. For a simple example with a 1,500-byte IP MTU, a 20-byte IPv4 header, and a 20-byte TCP header, the preliminary payload limit is 1,460 bytes. With a 40-byte IPv6 base header and a 20-byte TCP header, the corresponding subtraction gives 1,440 bytes. This example assumes no IP/TCP options or tunnel.

TCP options make the header longer; IPv6 extension headers, tunnels, or a smaller PMTU can also reduce actual data per segment. An MSS exchanged while opening a connection does not mean every later segment always carries that much data. [MSS, PMTU, and TCP options](/en/notes/network/tcp-options-mss-window-scaling/) explores path limits in more detail.

## Read a packet capture deliberately

Wireshark may show a relative value such as `Seq=1` to make a connection easier to read. When comparing absolute byte positions, check relative sequence numbering and account for the ISN. A host capture may also happen before the NIC segments data or finishes a checksum: TSO/GSO can make one captured unit larger than a segment on the wire, while GRO can combine received data. The capture point determines what you can observe.

An “incorrect” checksum in an outgoing capture does not prove the packet was corrupted on the network; the NIC may calculate it after the capture point. To conclude that the checksum is wrong, capture on the wire or inspect offload settings first.

## Check your understanding

**A sends a SYN with Seq 1000 and then 500 data bytes. What are the first byte, last byte, and next ACK?** The first byte is 1001, the last is 1500, and the next ACK is 1501.

**Does SACK replace the ordinary ACK?** No. The ACK confirms continuous data; SACK adds information about blocks beyond a gap.

**Does MSS 1460 mean every Ethernet packet is 1460 bytes long?** No. MSS limits TCP payload; TCP/IP headers, PMTU, and options affect packet size.

**If Data Offset is 7, where does TCP data begin?** The header is `7 × 4 = 28` bytes: the 20-byte base header plus 8 bytes of options/padding. Data begins just after byte 28.

**Can TCP omit its checksum when the local Ethernet link already has a frame check?** No. The TCP checksum is mandatory and checked by the receiving TCP endpoint; a link-layer check has a different scope and does not replace it. The TCP checksum detects accidental errors, not deliberate tampering or identity.

**A segment has `SEG.SEQ=5001`, four payload bytes, and an Urgent Pointer of 2. Which range is marked urgent?** The pointer marks the end at `5001+2=5003`, so the urgent range is `[5001,5003)`. Those two bytes remain in the byte stream; they do not bypass the remaining bytes.

## Summary

- Sequence numbers count bytes in each direction; SYN and FIN consume sequence space.
- ACK N reports the next byte needed, not the number of a packet just received.
- The TCP checksum covers the segment and an IP pseudo-header; it is mandatory but is not authentication.
- The 4-tuple identifies a TCP connection; it is not a security identity.
- MSS, Window Scale, SACK, and Timestamps are negotiated or used through size-limited options.
- MTU, MSS, TCP options, and offload all affect what a capture displays.
