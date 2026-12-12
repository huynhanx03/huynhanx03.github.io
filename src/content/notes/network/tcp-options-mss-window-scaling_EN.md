---
title: "TCP options: MSS, large windows, SACK, and timestamps"
category: "Network"
tags: ["network", "tcp", "protocol"]
description: "Follow TCP options from connection setup through data transfer: what limit or information each option changes, and what it leaves unchanged."
updated: 2026-10-28
sources:
  - title: "Transmission Control Protocol (RFC 9293)"
    url: "https://www.rfc-editor.org/rfc/rfc9293.html"
  - title: "TCP Extensions for High Performance (RFC 7323)"
    url: "https://www.rfc-editor.org/rfc/rfc7323.html"
  - title: "TCP Selective Acknowledgment Options (RFC 2018)"
    url: "https://www.rfc-editor.org/rfc/rfc2018.html"
  - title: "TCP Options and Maximum Segment Size (RFC 6691)"
    url: "https://www.rfc-editor.org/rfc/rfc6691.html"
  - title: "TCP User Timeout Option (RFC 5482)"
    url: "https://www.rfc-editor.org/rfc/rfc5482.html"
  - title: "The TCP Authentication Option (RFC 5925)"
    url: "https://www.rfc-editor.org/rfc/rfc5925.html"
translationKey: "network/tcp-options-mss-window-scaling"
---

TCP keeps its byte-stream service, but the endpoints often need to exchange additional information to choose segment sizes, represent large receive windows, or report bytes that arrived out of order. TCP options carry that information in the header. They do not turn TCP into a message protocol or guarantee that the application has processed the data.

## One shared limit: the option area is at most 40 bytes

The basic TCP header is 20 bytes long. The Data Offset field uses 4-byte units and can represent a header up to 60 bytes, so the option area can hold at most 40 bytes. Each endpoint sends some options in SYN segments to announce capabilities or limits. Other options appear in ACKs or data segments while the connection is active.

An option has a kind code. Most options also have a length field that counts the Kind and Length bytes themselves. EOL marks the end of the list; NOP adds one byte to align the next option. Because the space is small, the endpoints cannot always carry every option in the same segment. A middlebox can also remove or modify an option, so a capture at one endpoint does not necessarily show exactly what the peer received.

## MSS: a receive limit for data in each segment

The Maximum Segment Size (MSS) is the largest number of TCP data bytes that **the endpoint sending the option is willing to receive in one segment**. MSS excludes the IP and TCP headers. An endpoint advertises its MSS in a SYN; its peer uses that limit when sending in the opposite direction. The peers do not negotiate one single shared MSS.

Suppose A sends a SYN with MSS 1460. A is telling B that it can receive at most 1460 bytes of TCP data in one segment. If the path MTU is 1500 bytes and the path uses IPv4 with a basic TCP header, the usual calculation is:

| Component | Bytes |
| --- | ---: |
| Path MTU | 1500 |
| Basic IPv4 header | −20 |
| Basic TCP header | −20 |
| Remaining TCP data | 1460 |

The MSS option does not promise that every outgoing packet will always carry exactly 1460 data bytes. The sender must also account for the actual headers in that segment and the path limit. For example, if a segment carries 12 additional bytes of TCP options over the same 1500-byte IPv4 path, at most 1448 data bytes remain: <code>1500 − 20 − (20 + 12)</code>. If the path crosses a PPPoE link with an MTU of 1492, the same segment has room for <code>1492 − 20 − 32 = 1440</code> data bytes. RFC 6691 therefore distinguishes the MSS advertised in the option from the data reduction required when the actual packet includes IP or TCP options.

If a SYN contains no MSS option, RFC 9293 sets the default send MSS to 536 bytes for IPv4 or 1220 bytes for IPv6. These defaults allow the endpoints to interoperate; they do not reveal the MTU of every link on the current path. See [Path MTU Discovery](/en/notes/network/path-mtu-discovery-black-hole/) for how TCP handles path MTU and oversized packets.

## Window Scale: representing receive windows above 65,535 bytes

The Window field in a TCP header is only 16 bits, so its directly encoded maximum is 65,535 bytes. On a high-bandwidth path with a long RTT, the amount of data that needs to be in flight can be much larger. If the receive window stays capped at 65,535 bytes, the sender may have to wait for ACKs while the receiver still has room.

The Window Scale option lets both endpoints interpret the Window field using a power-of-two scale. Each endpoint sends its own factor in a SYN; that factor tells the peer how to interpret windows later advertised by that endpoint. The two directions can use different factors. Both endpoints must send the option to enable scaling; if one does not, the connection does not use it. The shift count ranges from 0 to 14; 0 means no scaling, while 14 represents at most 65,535 × 2¹⁴ = 1,073,725,440 bytes, about 1 GiB. The Window fields in SYN and SYN-ACK are not scaled.

For example, if an endpoint advertises a scale of 7, a Window value of 60,000 in an ordinary ACK represents <code>60,000 × 2⁷ = 7,680,000</code> bytes. The factor only expands how a receive window is represented. It does not increase the actual buffer, remove the congestion-window limit <code>cwnd</code>, or make the link faster. Throughput still depends on permitted in-flight data, RTT, loss, and other limits. [RFC 7323](https://www.rfc-editor.org/rfc/rfc7323.html) specifies Window Scale and TCP Timestamps.

## SACK: identifying data received out of order

A cumulative ACK reports the next byte the receiver still expects. If it has received bytes 2000–2999 but not bytes 1000–1999, the ACK still points to 1000. From the cumulative ACK alone, the sender knows there is a gap but not which later ranges have arrived.

Selective Acknowledgment (SACK) adds ranges of bytes that the receiver has successfully received:

| Byte range | Receiver's result |
| --- | --- |
| 0–999 | Received contiguously |
| 1000–1999 | Still missing |
| 2000–2999 | Received out of order |

In this case, the receiver still ACKs 1000 and may also send the SACK block <code>[2000, 3000)</code>. The sender can retain the range known to have arrived and prioritize retransmitting <code>[1000, 2000)</code>. When the missing range arrives, TCP can deliver the byte stream to the application in order.

The endpoints announce SACK-Permitted in their SYNs; SACK blocks appear in later segments. Cumulative ACK remains necessary: it confirms the contiguous receive boundary, while SACK describes additional ranges to its right. The header has only 40 bytes for all options, so the number of blocks that fit in one segment is limited. The sender also needs recovery logic that uses the blocks; receiving a SACK option alone does not determine when or in what order retransmissions happen. RFC 2018 defines SACK blocks; recovery from loss is covered in the [retransmission and SACK note](/en/notes/network/tcp-retransmission-rto-sack/).

## Timestamps: measuring RTT and recognizing old segments

The TCP Timestamps option has Kind `8` and is 10 bytes long (padding can bring it to 12). `TSval` is the sender's nondecreasing 32-bit clock; `TSecr` echoes a timestamp recently received from the peer. `TSecr` is valid only when the segment has ACK set; otherwise, it should be zero and the receiver ignores it. The clocks are not calendar clocks and do not need synchronized time. The option is negotiated only when both SYN and SYN-ACK contain it; their timestamps initialize PAWS state. After successful negotiation, every non-RST segment must carry it for the life of the connection. If an ordinary segment lacks a negotiated option, the receiver should silently drop it but must not abort the connection just for that reason. If the handshake did not negotiate timestamps, an option that appears later is ignored. See [RFC 7323 §3.2](https://www.rfc-editor.org/rfc/rfc7323.html#section-3.2) and [§§5.2–5.3](https://www.rfc-editor.org/rfc/rfc7323.html#section-5.2).

Timestamps have two main uses: Round-Trip Time Measurement (RTTM), explained in the [RTT/RTO note](/en/notes/network/tcp-rtt-estimation-rto/), and PAWS (Protection Against Wrapped Sequences). PAWS protects an active connection from old segments belonging to **that same connection**, when its 32-bit sequence number wraps and an old number could appear to fall inside the current window.

### PAWS compares timestamps in 32-bit serial arithmetic

`TS.Recent` stores the receiver's current timestamp reference. Because timestamps are 32-bit and wrap, they cannot be compared as ordinary integers. RFC 7323 uses unsigned serial arithmetic: `s` is older than `t` when `0 < (t − s) mod 2³² < 2³¹`. For example, if `TS.Recent=0x00000001` and a new segment carries `TSval=0xFFFFFFFE`, the latter looks numerically larger in a direct comparison, but is three ticks older by modulo subtraction, so PAWS recognizes the stale copy.

When a segment first arrives with Timestamps, if its timestamp is older than a still-valid `TS.Recent` and the segment is not an RST, the receiver sends an ACK and discards it before ordinary sequence-window acceptance. This applies to data and ACK segments, not just payload. A segment with an acceptable timestamp still has to pass TCP's sequence/window checks. PAWS does not discard new data merely because it arrived out of order: the receiver can queue an acceptable segment. The timestamp is checked only on first arrival; when a hole is later filled and queued segments are released, their timestamps are not checked again. This processing order is specified in [RFC 7323 §5.3](https://www.rfc-editor.org/rfc/rfc7323.html#section-5.3).

The receiver does not replace `TS.Recent` unconditionally with the newest timestamp it sees. RFC state also includes `Last.ACK.sent`; it updates the reference only when both `SEG.TSval >= TS.Recent` and `SEG.SEQ <= Last.ACK.sent`. The sequence condition keeps the timestamp reference aligned with ACK progress—especially with delayed ACKs or a sequence hole—instead of letting a newly arrived out-of-order segment advance it too early. When the hole is filled, the timestamp of the segment that advances the byte stream is used to continue updating and echoing the reference.

`TS.Recent` can become stale if a connection remains idle long enough for the peer's clock to wrap its sign bit. With the RFC 7323 clock range of one tick per 1 ms to one second, that sign-bit wrap can take from 24.8 days to many thousands of days. Because the receiver does not know the peer's clock rate, the RFC requires an implementation to invalidate `TS.Recent` after more than 24 days idle; if a PAWS check fails but the state has expired, the segment is accepted and the reference updated. This handles a long-idle connection; it is not a timeout applied to every connection.

The RFC also constrains the clock: timestamps must be monotonic; the clock must not be so slow that it fails to advance within each 2³¹ bytes sent, and should advance at least once per receive window's worth of data for useful RTTM. It must not be so fast that the 32-bit cycle is shorter than the MSL. RFC 7323 chooses a design interval of about 1 ms to one second; this is not a promise that every OS uses the same clock. Wrap, idle, and clock rules are in [RFC 7323 §§5.4–5.5](https://www.rfc-editor.org/rfc/rfc7323.html#section-5.4).

PAWS does not replace protection for a **new connection incarnation** reusing the same address and ports. Guarding against segments left over from an old connection still relies on MSL and TCP connection-lifetime rules; RFC 7323 says PAWS alone is not enough to remove those requirements. RST segments are also not discarded solely because TSval is old: RFC 7323 exempts RST from the PAWS check and does not update connection state from its Timestamps option; `TSecr` may be used for a stricter RST acceptance check.

PAWS also cannot repair every failure below TCP. RFC 7323 notes that incorrect IP fragment reassembly can produce corrupted data even when TCP checks timestamps; it therefore requires a TCP implementation with PAWS to support Path MTU Discovery and avoid IP fragmentation. See the [Path MTU Discovery note](/en/notes/network/path-mtu-discovery-black-hole/) for detecting a path MTU below the interface MTU and black holes that drop large packets.

### Timestamps are not authentication and can reveal a fingerprint

PAWS relies on timestamp order, not secrecy. A forged packet that gets inside the receive window and carries a timestamp from the “future” can advance `TS.Recent`, causing later valid segments to look old. Timestamps are not a cryptographic signature; a connection that needs spoofing protection requires an appropriate authentication mechanism.

A timestamp taken directly from the system clock can also expose activity patterns or help fingerprint an operating system. RFC 7323 recommends adding a random offset per connection. TCP option ordering, combinations, and padding can also contribute to device fingerprinting; randomizing the timestamp alone does not remove every clue. See [RFC 7323 §§7–7.1](https://www.rfc-editor.org/rfc/rfc7323.html#section-7) for the security and privacy discussion.

## UTO, TCP-AO, and limits that must not be confused

The TCP User Timeout Option (UTO) lets an endpoint advertise how long it is willing to keep a connection when transmitted data remains unacknowledged. The value is advice for the peer to consider; it does not force the peer to use the same timeout. UTO differs from the retransmission timeout (RTO): RTO determines when TCP retries a segment, while the user timeout is a broader threshold for closing a connection after an extended wait. Support and application configuration depend on the TCP stack.

The TCP Authentication Option (TCP-AO) adds an authentication code that a peer with the right key can validate. The endpoints can configure a master key, derive a traffic key for the connection, and identify a key during rollover; arranging and distributing keys remains outside the option. With configured keys, TCP-AO can protect TCP segment authenticity/integrity, but it does not encrypt application data. TLS protects application data at the TLS session layer, but it does not replace every protection for the TCP header or connection control.

## Reading options in a packet capture

In SYN and SYN-ACK segments, inspect MSS, Window Scale, SACK-Permitted, and Timestamps to see what the endpoints exchanged. After the handshake, read the Window field together with the negotiated scale; look for ACKs with SACK blocks when data arrives out of order. If a capture is taken on the sending host, NIC offload can make the visible segment boundaries differ from the packets that actually leave the interface.

Do not infer from one option that the connection is encrypted, that the application received a message, or that every device along the path preserved the option. Each option solves a specific problem within a limited scope.

## Check your understanding

**A advertises MSS 1460 to B. Which endpoint says it can receive up to 1460 bytes?** A. B uses that limit when choosing how much data to send to A.

**Does a Window of 60,000 with scale 7 always mean the sender may immediately send 7,680,000 bytes?** No. That is the scaled receive window; the sender is also limited by unacknowledged data, <code>cwnd</code>, and connection state.

**Is an ACK of 1000 inconsistent with a SACK block <code>[2000, 3000)</code>?** No. The ACK is the next missing byte in the contiguous range; SACK reports a later range that has arrived.

## Read next

See [Path MTU Discovery](/en/notes/network/path-mtu-discovery-black-hole/) to calculate packet size along a path, then read [TCP retransmission and SACK](/en/notes/network/tcp-retransmission-rto-sack/) to follow how a sender uses ACKs and SACK when data is lost.
