---
title: "TCP State: Half-Close, Simultaneous Open, and Reset"
category: "Network"
tags: ["network", "tcp", "state machine", "rst"]
description: "Trace less common transitions, incoming queues, half-open states, and the meaning of RST and TIME_WAIT."
updated: 2026-10-29
translationKey: "network/tcp-state-edge-cases"
---

TCP has many states because the two stream directions can close independently, handshakes can time out, and packets can arrive late. Remembering only “SYN, then ACK, then FIN” is not enough to debug a real server.

## Half-close

After one side sends FIN, it indicates that it has no more data to send in that direction. It can still receive bytes from its peer until the other direction closes. An application can call `shutdown(SHUT_WR)` and continue reading a response; closing the entire socket too early may lose data at the application level.

## Simultaneous open and close

Both endpoints may send SYN at the same time in some protocol workflows, or may begin closing simultaneously. The state machine has transitions for these cases; do not assume the client is always the active opener and the server is always a passive listener.

## RST and half-open connections

RST reports that TCP cannot continue a connection in its current state, but the receiver still validates the segment against its state and sequence number before accepting the reset. Seeing the RST bit in a capture therefore does not prove that the application deliberately aborted; the kernel may generate a reset when no matching listener or connection state exists, and a middlebox may generate one too. After a valid RST is accepted, the TCP transition depends on the current state.

If a host restarts, its peer may retain old state and send a segment to an endpoint with no matching connection. This is one form of a half-open connection. TCP usually discovers it through retransmission and timeout; it does not instantly detect every host or path failure.

## TIME_WAIT, tuple reuse, and TWA

An actively closing endpoint usually retains TIME_WAIT after the final ACK. The classic state-machine model describes this interval as `2 × MSL`, where MSL (*Maximum Segment Lifetime*) is the maximum lifetime of a segment; the actual duration depends on the TCP stack. The state remains long enough to ACK a retransmitted FIN and reduces the risk that an old segment from the previous incarnation will be mistaken for data on a new connection with the same four-tuple (the two IP addresses and two ports at both ends).

One edge case shows why the state still matters after old payload has been discarded:

1. An old segment reaches endpoint A while A is in TIME_WAIT. A does not accept it as new data and sends an ACK showing the next sequence position A will send and the next byte it expects to receive.
2. Peer B has deleted the old connection, so the ACK matches no state at B. B sends an RST.
3. If A accepts that RST and deletes TIME_WAIT early, the tuple may be reused while old segments can still appear. This sequence is called **TIME-WAIT Assassination (TWA)**.

[RFC 1337](https://www.rfc-editor.org/rfc/rfc1337.html) describes the hazard and proposes ignoring RSTs in TIME_WAIT; it is an Informational memo, not a TCP standard. [RFC 9293 §3.10.7](https://www.rfc-editor.org/rfc/rfc9293.html#section-3.10.7) describes the baseline event processing, while actual handling depends on the implementation. PAWS (Protection Against Wrapped Sequences) uses timestamps to identify some old segments, but cannot prevent every TWA case, such as when an old segment and the current timestamp fall within the same clock tick. See the [TCP timestamps and PAWS note](/en/notes/network/tcp-options-mss-window-scaling/), [detailed reset trace](/en/notes/network/tcp-fin-time-wait-and-reset/), and [how TCP distinguishes old and new incarnations](/en/notes/network/tcp-connection-state-machine/).

Do not confuse **binding a local port** with **safely reusing a four-tuple**. `SO_REUSEADDR` changes some local bind rules; it does not by itself remove sequence-space protection. A TCP stack may accept a new SYN before TIME_WAIT expires when sequence-number or timestamp conditions permit, but that is a separate TCP mechanism. See the RFC 6191 comparison and examples in the [state-machine note](/en/notes/network/tcp-connection-state-machine/).

## TIME_WAIT and the incoming backlog

A listener may have one queue for handshakes in progress and another for established connections waiting for `accept`; exact limits and names depend on the kernel. A full queue can drop SYNs or delay connections, but raising the backlog does not solve sustained capacity problems.

## Summary

- FIN closes one direction; a half-close lets the other side continue sending.
- Simultaneous open and close have valid state transitions.
- RST differs from FIN: a reset must pass state-dependent checks and is not graceful closure.
- TIME_WAIT retains state to re-ACK a retransmitted FIN and protect the tuple; a peer's reset can trigger TWA on implementations that accept it.
- Backlog is a kernel queue, not a limit on workers or total connections.

## Check your understanding

**Can a socket still receive bytes after FIN?** Yes, in the opposite direction.

**Does RST always come from the application?** It may come from the kernel or a middlebox.

**A is in TIME_WAIT, receives an old segment, sends an ACK, then receives an RST from B. Why can the RST be harmful even though the old data was discarded?** If the implementation deletes TIME_WAIT in response, it ends tuple protection early; this is the TWA mechanism analyzed by RFC 1337.

**Does a full backlog always mean the process has used all its workers?** It may be the accept or handshake queue; inspect which one.

## Further reading

Read [TIME_WAIT and reset](/en/notes/network/tcp-fin-time-wait-and-reset/), [the TCP state machine and tuple reuse](/en/notes/network/tcp-connection-state-machine/), then [timeouts and retransmission](/en/notes/network/tcp-rtt-estimation-rto/) to see how TCP progresses when an ACK is lost or delayed.
