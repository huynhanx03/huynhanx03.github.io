---
title: "Nagle's Algorithm, Delayed ACKs, and TCP Latency"
category: "Network"
tags: ["network", "tcp", "latency"]
description: "Explain how Nagle's algorithm interacts with delayed ACKs, and how to measure the effect instead of disabling optimizations by guesswork."
sources:
  - title: "Congestion Control in IP/TCP Internetworks"
    url: "https://www.rfc-editor.org/rfc/rfc896.html"
  - title: "Requirements for Internet Hosts — Communication Layers"
    url: "https://www.rfc-editor.org/rfc/rfc1122.html"
  - title: "Transmission Control Protocol (TCP)"
    url: "https://www.rfc-editor.org/rfc/rfc9293.html"
updated: 2026-10-28
translationKey: "network/tcp-nagle-delayed-ack-latency"
---

When an application sends several small pieces of data, TCP must balance two goals: send immediately to reduce waiting, or combine pieces to reduce segment count. Nagle acts at the sender; delayed ACK acts at the receiver. They reduce packets for many workloads, but a request/response flow can wait for an ACK before sending its next piece.

## An ACK can travel with a response

In an interactive application, the client sends one byte that the user just typed. The server receives it, and the application creates an echo byte to send back. The server's TCP can place the ACK for the client byte and the echo data in the same segment. If the ACK is sent before the echo is ready, the server needs another segment for the response. Combining an ACK with useful data often reduces packet count while preserving the two independent byte streams.

Combining them depends on when application data is ready and when TCP decides to send the ACK; TCP does not guarantee one packet for each typed character. PSH does not define a message boundary or force Nagle to send a small piece immediately while data remains unacknowledged.

## When does Nagle hold data?

Assume a connection has no unacknowledged bytes. The application calls `write()` with 12 bytes, less than the effective MSS. TCP can send them immediately because nothing is already in flight. Before the ACK returns, the application calls `write()` with 8 more bytes. Under Nagle, TCP holds those 8 bytes in the send buffer if the queued data is still smaller than a full segment; it sends them after the outstanding data is acknowledged or the buffer can fill an MSS. The PSH flag does not make TCP bypass this rule.

This rule combines small writes while the network is busy, reducing headers and processing cost. However, if the application or peer is waiting for the bytes being held, message completion can depend on when the ACK arrives.

## Delayed ACK reduces feedback traffic

A receiver could acknowledge every segment, but that would create nearly as many reverse-path ACKs as data segments. Delayed ACK allows an ACK to be combined with a response or to acknowledge two full-sized segments at once. [RFC 9293 §3.8.6.3](https://www.rfc-editor.org/rfc/rfc9293.html#section-3.8.6.3) requires that an ACK not be delayed for more than 0.5 seconds and recommends at least one ACK per two full-sized segments or `2 × RMSS` bytes of new data. These are the standard's limit and minimum ACK rate; applications should not assume every system uses the same timer value.

## Follow one wait

Suppose the client has sent a complete request, and the server creates its response in two parts: one full-MSS segment followed by a 200-byte tail. The full segment is sent first. When the server application writes the extra 200 bytes while the first segment is still unacknowledged, Nagle holds the tail in the send buffer.

The client receives the first segment but not enough of the response to complete its operation. It briefly delays the ACK to see whether it can combine that ACK with data sent in the reverse direction. The server needs the ACK to send the rest of the response; the client application is waiting for that remaining response.

| Step | Server | Client | Why progress pauses |
| --- | --- | --- | --- |
| 1 | Sends a full-MSS response segment | Has not received data yet | The first segment creates outstanding data |
| 2 | Writes another 200 bytes; Nagle holds them | Receives the first segment, but the response is incomplete | The server has unsent data; the client has no reverse data to piggyback with its ACK |
| 3 | Waits for the ACK of the first segment | Delayed-ACK timer is running | The server waits for an ACK while the client application waits for more response data |
| 4 | Receives the ACK and sends the remaining 200 bytes | Receives the complete response | The delayed-ACK timer emits an ACK and breaks the wait |

This is a temporary deadlock: the delayed-ACK timer eventually emits an ACK, so TCP makes progress. The exact time depends on how the application divides the response, when segments arrive, and the stack's ACK policy. If the server batches enough response data before sending, or the client has reverse-path data to piggyback with its ACK, the wait does not occur.

A measurement in the book illustrates why fewer packets do not always mean lower latency: in a trace with an RTT near 190 ms, disabling Nagle produced 19 packets and completed in about 0.58 seconds; enabling Nagle reduced this to 11 packets but took about 0.80 seconds. For that workload, batching reduced packets but made some steps wait for an ACK. This is the result of one trace, not a fixed delay for every connection.

## Choose a response for the workload

First inspect message boundaries in the application. If the protocol already has a complete request, combining its pieces and sending them together usually avoids a wait between small writes. If the application needs to send each small piece immediately and measurement shows Nagle exceeds its latency budget, `TCP_NODELAY` can be enabled on that socket. On Linux, this option disables Nagle for that connection; congestion control, flow control, and other send limits still apply.

Disabling Nagle can increase packet rate, header overhead, and CPU work. It does not bypass the peer's delayed ACK, give TCP message boundaries, or fix buffering in an application library or queueing on the network path. Decide from end-to-end latency and cost on the actual workload, not from the intuition that every small request must be sent immediately.

When diagnosing, compare application `write()`/`read()` times with segments and ACKs at both ends. `tcpdump`/Wireshark can show sequence numbers, ACKs, and waits; `ss -ti` reports TCP state on Linux. A host capture can show segmentation differently because of TSO/GSO/GRO, so distinguish TCP's segments from frames observed on the path.

## Change one condition

**The client writes 12 bytes, waits for an ACK, then writes 8 more. If it combines all 20 bytes into one write and there are no other limits, does Nagle still have a reason to hold the second part?** No. TCP has all 20 bytes before its first send and can send them in one small segment when the window permits. A smaller MSS or a closed window could still split or hold data.

**Does enabling `TCP_NODELAY` guarantee an earlier server response?** No. It removes Nagle's condition at the client; the server may still wait for a complete message, ACKs may still be delayed, and a network queue may still add latency.

## Further reading

Flow control determines how many more bytes the receiver can accept; congestion control determines how many bytes the sender may put on the network.
