---
title: "TCP service model: byte streams, ports, and reliability"
category: "Network"
tags: ["network", "tcp", "transport", "socket"]
description: "Understand how TCP provides an ordered byte stream with ACKs, retransmission, and windows—and what it cannot promise to applications."
sources:
  - title: "Transmission Control Protocol (TCP) (RFC 9293)"
    url: "https://www.rfc-editor.org/rfc/rfc9293.html"
  - title: "TCP Congestion Control (RFC 5681)"
    url: "https://www.rfc-editor.org/rfc/rfc5681.html"
  - title: "Computing TCP's Retransmission Timer (RFC 6298)"
    url: "https://www.rfc-editor.org/rfc/rfc6298.html"
  - title: "TCP Selective Acknowledgment Options (RFC 2018)"
    url: "https://www.rfc-editor.org/rfc/rfc2018.html"
  - title: "TCP Extensions for High Performance (RFC 7323)"
    url: "https://www.rfc-editor.org/rfc/rfc7323.html"
  - title: "The Addition of Explicit Congestion Notification (ECN) to IP (RFC 3168)"
    url: "https://www.rfc-editor.org/rfc/rfc3168.html"
  - title: "More Accurate Explicit Congestion Notification (AccECN) Feedback in TCP (RFC 9768)"
    url: "https://www.rfc-editor.org/rfc/rfc9768.html"
updated: 2026-10-30
translationKey: "network/tcp-service-byte-stream"
---

Imagine an application sends `HELLO` and then `WORLD` over TCP. TCP does not preserve the two writes as two messages. It treats them as the byte string `HELLOWORLD`, divides that stream into segments suited to the path, and helps the other endpoint receive the bytes in order.

That is TCP's central contract: **a logical connection between two endpoints, a full-duplex ordered byte stream, and recovery from lost data within the connection**. The connection is state at the two hosts, not a dedicated physical circuit across the Internet.

## What does TCP provide?

| Property | What TCP does | What it does not mean |
| --- | --- | --- |
| Connection-oriented | The two TCP endpoints establish state before exchanging application data. | The network reserves bandwidth or keeps one route for the connection. |
| Reliable byte stream | Detects errors with a checksum, removes duplicates, reorders data, and retransmits when needed. | The application processed the data, stored it durably, or committed a transaction. |
| Full-duplex, point-to-point | Both directions may send independently; each connection has exactly two endpoints. | TCP supports broadcast or multicast. |
| Flow control | Limits outstanding data to protect the receiver's buffer. | TCP knows how much space remains in routers along the path. |

An application writes bytes to a socket; TCP may combine writes or split one write into multiple segments. At the receiving end, one `read()` may return fewer bytes than requested, exactly the requested number, or bytes spanning several sender writes. The application must define its own framing and read in a loop until it has a complete message.

## ARQ turns loss into retransmission

IP can lose, duplicate, or reorder packets across a multi-hop path. TCP uses **Automatic Repeat Request (ARQ)**: the sender keeps copies of unacknowledged data, and the receiver reports the next byte it expects with an ACK. If a segment fails its checksum, the receiver discards it. If an ACK is lost, the sender may retransmit data the receiver already got; sequence numbers let TCP recognize the duplicate so the application does not receive the same bytes twice.

There are two different ways to handle bit errors. **Forward error correction (FEC)** adds redundant bits so the receiver can recover some damaged data without asking for a retransmission; what it can recover depends on the code and the error pattern. A checksum or CRC mainly **detects** that data may be corrupted; it does not reveal what the original byte was. At the TCP layer, if a checksum is invalid, the receiver discards the segment and does not advance its ACK over those bytes. The sender has to infer the gap from later ACKs or a timeout and retransmit. A link below TCP may use its own FEC or retries, but that is a separate mechanism.

For example, A sends sequence bytes 1001 through 1500. If B receives the entire range in order, ACK 1501 means B is waiting for byte 1501. If a segment in the middle is lost, B cannot use an ordinary ACK to confirm the later block; it may buffer the later bytes within its memory limit, while delivery to the application remains blocked at the missing byte. SACK can report additional out-of-order blocks, but it does not replace the cumulative ACK.

TCP numbers bytes, not packets. A stream can therefore be packetized into different segments when payload size, MSS, or path conditions change. Retransmission does not require resending the original “packet” with identical boundaries.

## What does a cumulative ACK confirm?

ACK N confirms that every byte before N has arrived in continuous order and reports N as the next byte expected. It does not say the application called `read()`, parsed the payload, wrote to a database, or returned a business result. An ACK may be combined with data in the reverse direction; each direction still has its own sequence space.

If an application must know that a request was processed durably, it needs an application-level response, such as a transaction identifier or commit result. A connection loss after a request is sent can leave an ambiguous state: the server may have completed the work while the client never received the response. Retries therefore often need idempotency or a unique request identifier.

## Rate-based and window-based control

There are two common ways to limit a sender so a receiver can keep up. **Rate-based flow control** gives the sender a data-rate budget; it must not send faster than that allocation. It can suit streams that need a controlled sending pace and can also be used with broadcast or multicast. **Window-based flow control** lets the receiver advertise how much in-flight data it can still accept; it can update that value as buffer space is released. TCP uses a window. ACK and window-update information often share one segment, but they answer different questions: which bytes arrived, and how many more bytes can the receiver accept?

## A sliding window keeps the path busy

An abstract three-packet window makes its edges easier to picture. Suppose packets 4, 5, and 6 are in the sender's window; packet 3 has been acknowledged, so the sender can release its saved copy. Packet 7 is ready but is beyond the right edge and cannot be sent yet. When ACK 4 arrives, the window moves one position to the right: the sender releases packet 4 and packet 7 becomes eligible. This is a packet-based illustration; real TCP counts bytes, so segment boundaries can change when data is repacketized.

**Stop-and-wait** allows only one segment to be outstanding for an ACK. In an idealized model with no segment or ACK loss that ignores transmission and processing time, if each segment carries 1,200 bytes and the RTT is 100 ms, the maximum throughput is about 1,200 × 8 / 0.1 = 96 kbit/s. If 10 segments can remain in flight, the ideal limit rises to about 960 kbit/s. This illustrates RTT's effect; it is not a benchmark.

More generally, if a window holds `W` packets of `S` bits each and the RTT is `R`, the idealized rate is about `W × S / R`. This assumes fast endpoints, no packet loss, and a path with no capacity bottleneck. A real transfer is also constrained by link rate, `rwnd`, `cwnd`, headers, processing, and retransmissions.

A sliding window allows multiple unacknowledged bytes to be in flight. As ACKs advance, the window slides and TCP can release the acknowledged part of its send buffer. A long-lived connection over a fast, high-RTT path needs a sufficiently large window to keep the path busy; window scaling lets TCP represent receive windows larger than the basic 16-bit field.

Two different limits control how much data may be in flight:

| Limit | Who sets it? | What does it protect? |
| --- | --- | --- |
| Receive window (`rwnd`) | The receiver advertises it in the TCP header. | Keeps the receiver's buffer from overflowing. |
| Congestion window (`cwnd`) | The sender estimates it from network conditions. | Prevents the sender from overwhelming routers and queues along the path. |

The amount of unacknowledged data the sender may keep in flight is constrained by both—often approximated as `min(rwnd, cwnd)`. The receive window is not a congestion measurement, and the congestion window is not the capacity advertised by the peer. See [flow control and windows](/en/notes/network/tcp-flow-control-windows/) and [congestion control](/en/notes/network/tcp-congestion-control/).

The receiver explicitly advertises its capacity with a window. Congestion is harder for a sender to observe directly: it may infer it from signals such as packet loss or increasing RTT. When ECN is negotiated, a router can mark congestion in an IP packet and the receiver can echo that information to the sender over TCP. ECN can signal congestion without first dropping that marked packet, but it does not reveal the exact queue state of every router. The response rules are specified in [RFC 3168](https://www.rfc-editor.org/rfc/rfc3168.html), with more accurate feedback in [RFC 9768](https://www.rfc-editor.org/rfc/rfc9768.html).

### Throughput and goodput differ when data is retransmitted

Throughput counts the amount of data transmitted over the network per unit time; **goodput** counts the new, useful data the application receives per unit time. When the sender retransmits, some bytes cross the network again without adding new data for the application.

Assume the first application byte has sequence number 1001 after the handshake, and the application reads bytes as soon as TCP delivers them. A sends three segments, each carrying 1,000 bytes:

| Event | Sequence space | What happens at the receiver | Cumulative ACK |
| --- | --- | --- | ---: |
| S1 arrives | [1001, 2001) | TCP can deliver the first 1,000 bytes to the application | 2001 |
| S2 is lost | [2001, 3001) | The receiver has no next contiguous range | 2001 |
| S3 arrives | [3001, 4001) | Buffers 1,000 out-of-order bytes; the application cannot read past the gap | 2001 |
| A retransmits S2, which now arrives | [2001, 3001) | Joins S2 with S3, then TCP can deliver the next 2,000 bytes in order | 4001 |

SACK may tell A that S3 arrived, but the cumulative ACK stays at 2001 until S2 fills the gap. In this trace, A transmitted 4,000 bytes of TCP payload in total when the retransmission of S2 is counted; application B received 3,000 distinct bytes. The difference is retransmission cost. This is an illustrative byte count, not a measured rate; it excludes headers, ACKs, waiting time, and any further retransmissions.

## The timer adapts to RTT

TCP cannot know in advance how long an ACK will take: load, queues, and routes change. Its retransmission timeout (RTO) is therefore based on RTT samples and their variation rather than one constant for every connection. A timeout that is too short causes unnecessary retransmissions; one that is too long delays loss detection. RFC 6298 specifies the baseline calculation and backoff; [RTT estimation and RTO](/en/notes/network/tcp-rtt-estimation-rto/) explains the `SRTT`/`RTTVAR` samples in detail.

At a high level, TCP manages a retransmission timer for data awaiting acknowledgment rather than a separate timer for every segment. Duplicate ACKs and SACK can also help a sender detect loss before the timer expires, depending on its recovery algorithm.

## A checksum detects errors; it does not authenticate identity

The TCP checksum covers the header, data, and an IP pseudo-header for each segment. It detects many transmission errors, but a 16-bit checksum is not strong proof of the integrity of a large object; an application may need to verify the complete content with its own checksum/hash and compare it with a trusted expected value. The checksum is also not a cryptographic signature, so it does not stop an attacker from deliberately modifying a packet. Applications that need peer authentication and protection in transit typically use TLS or a suitable mechanism at a higher layer.

## Urgent data does not create a second stream

URG and the Urgent Pointer mark data within TCP sequence space; they do not create a separate connection or transport channel. Some socket APIs can expose the urgent part through a separate read, but application-visible behavior depends on the API and implementation. For a new protocol, explicit framing or a separate control channel is usually easier to use.

## Summary

- TCP creates a logical connection between two endpoints and delivers an ordered byte stream.
- Sequence numbers, cumulative ACKs, checksums, and retransmission work together to recover from loss.
- Sliding windows improve throughput over high-RTT paths; the receive and congestion windows solve different constraints.
- An ACK confirms transport receipt, not that the application finished its work.
- Applications still need framing, timeouts, retry handling, and their own business semantics.

## Check your understanding

**Does one `write()` correspond to one segment or one `read()`?** No. TCP can split and combine data; the application must frame its messages.

**Does ACK 1501 mean B processed the request?** No. It only confirms that TCP received all bytes before 1501 in order.

**If the TCP checksum detects a corrupted segment, can it repair the wrong byte?** No. The checksum detects a likely error; TCP discards the segment and relies on retransmission. FEC at another layer may recover some errors within that code's capability.

**Does a small receive window mean the network is congested?** No. It describes the receiver's advertised capacity; the sender's congestion window separately estimates the network.

**Does an ECN mark mean B's receive buffer is full?** No. It reports that a router encountered congestion on the path; the receive window separately describes B's capacity to accept data.

**If every TCP segment has a valid checksum, is the file written on the receiver guaranteed to match the source file?** No. TCP checks segments on the connection; if the application needs to verify the final object, it must check the complete content against a trusted value.

**Which model fits a protocol that needs to cap the sender at a roughly fixed rate as RTT changes?** Rate-based flow control assigns a budget per unit time. Window-based control limits in-flight data, so the corresponding rate also depends on RTT.

**In the three-packet model, the window contains packets 4–6 and packet 7 is ready. What does ACK 4 do?** The window moves one position to the right; the sender may release packet 4 and packet 7 enters the sendable range. Real TCP applies this idea to byte sequence space.

**The first byte has sequence number 1001; A sends three 1,000-byte segments, the second is lost, and it is retransmitted once. If the application reads as soon as contiguous data is available, how many payload bytes did A transmit, and how many new bytes can the application receive?** A transmitted 4,000 payload bytes including the retransmission; the application can receive 3,000 distinct bytes. While the second segment is missing, it cannot read past the gap to get the third segment.

## Read next

To read a packet capture correctly, follow sequence space, flags, and options in the TCP header.
