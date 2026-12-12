---
title: "TCP handshake, connection teardown, and TIME_WAIT"
category: "Network"
tags: ["network", "tcp", "handshake", "time-wait"]
description: "Follow SYN/SYN-ACK/ACK, FIN/RST, and TCP states when connections open, close, or fail."
updated: 2026-10-29
translationKey: "network/tcp-connection-state-machine"
---

A TCP connection is not a fixed physical wire; it is state at the two endpoints identified by source/destination addresses and ports plus protocol. The handshake establishes sequence space and some options; closing is a separate state exchange.

## Three-way handshake

1. The client sends SYN with its Initial Sequence Number (ISN).
2. The server replies with SYN-ACK, acknowledging the client's ISN and providing its own ISN.
3. The client ACKs; both sides can send data under the established state.

The SYN bit consumes one sequence number in addition to any application bytes present; in the no-data handshake shown here, SYN and SYN-ACK each consume one position ([RFC 9293](https://www.rfc-editor.org/rfc/rfc9293.html#section-3.4)). Each side therefore acknowledges the peer's ISN with ISN+1. The handshake negotiates capabilities/options and proves both directions can receive the initiating messages; it **does not authenticate the server's identity**. TLS or an application protocol provides identity and data protection. If SYN or SYN-ACK is lost, TCP retries with timers and increasing wait intervals; timing and retry count depend on the stack and policy, so packet-trace numbers in a book are not a general SLA.

The SYN queue/backlog is affected by server load and configuration. SYN cookies mitigate some queue-exhaustion attacks; they do not replace firewalls or comprehensive connection limits.

## ISNs distinguish connection incarnations

An ISN is the first sequence number in one direction of a TCP connection. Each endpoint chooses its own ISN; the two directions do not share a sequence. TCP needs ISN selection that makes it difficult for a delayed segment from an earlier connection incarnation to be mistaken for data in a new one. This can happen when the same 4-tuple is reused too soon, or when an endpoint restarts and forgets its old sequence numbers: individual segments carry no separate “connection incarnation” label that lets the receiver distinguish the two.

ISNs also have a security goal. An off-path attacker may try to guess a valid sequence number and forge a segment, so ISNs should be hard to predict across connections. [RFC 9293 §§3.4.1–3.4.3](https://www.rfc-editor.org/rfc/rfc9293.html#section-3.4.1) requires a clock for time-driven ISN selection and recommends `ISN = M + F(local IP, local port, remote IP, remote port, secret key)`, where `F` is a keyed pseudorandom function over the 4-tuple. The `M` component advances sequence numbers over time; `F` makes observing one connection less useful for predicting another connection's ISN. This explains the design goal and shape, not a formula application code should implement itself. A hard-to-guess ISN only reduces off-path forgery risk; it does not authenticate a peer, encrypt data, or protect against someone who can directly observe traffic.

The book also places this model in historical context. [RFC 793](https://www.rfc-editor.org/rfc/rfc793.html) proposed a 32-bit ISN counter that advanced by roughly one every four microseconds; the goal was to move the sequence space forward over time and reduce overlap between old segments and a new connection incarnation. The 2012 edition describes Linux as combining a clock with a per-4-tuple offset: a hash uses a periodically changed secret, with some bits identifying the secret epoch and the rest derived from the hash. It also reports that Windows used a similar approach based on RC4. These are historical descriptions from that edition, not guarantees about current Linux or Windows source code or defaults. Keep the two goals separate: the clock advances sequence numbers; the keyed pseudorandom component makes ISN guessing harder. RFC 9293 is the current TCP specification and presents the `M + F` form; the TCP stack owns the algorithm details.

### Quiet time only concerns lost sequence state

Suppose an endpoint restarts and loses the sequence numbers for a connection that was still active. A segment from the old connection may still be delayed in the network. If the endpoint immediately reuses the same 4-tuple and overlapping sequence numbers, the peer could mistake old data for new data. Quiet time is a wait that lets old segments drain from the network. [RFC 9293 §3.4.3](https://www.rfc-editor.org/rfc/rfc9293.html#section-3.4.3) describes waiting at least one MSL before emitting TCP segments when the endpoint has lost sequence-number knowledge; the RFC sets MSL to two minutes as an engineering choice.

This is a recovery case after state loss, not a timer that runs before every connection and not TIME_WAIT. TIME_WAIT retains state for a connection that has closed; quiet time concerns an endpoint restarting or recovering after forgetting sequence numbers for an active connection. The RFC also says this condition is now uncommon and the wait is generally unnecessary in most current implementations. If the endpoint still knows the sequence numbers it used, it can continue in a higher sequence space without this wait. So do not read historical quiet time as a fixed sleep every server must perform at startup.

The book also illustrates losing the TIME_WAIT state itself. Suppose an old connection has just closed, and the actively closing side still retains TIME_WAIT so its four-tuple cannot be reused while old segments may still exist. If that host crashes, reboots before those segments expire, and immediately reuses the same four-tuple, the old timer and TCB are gone. Once the peer establishes a new incarnation, a delayed segment from the old incarnation could be mistaken for new data if the sequence spaces overlap. The key is that the crash erased the evidence TIME_WAIT was retaining; choosing a new ISN does not prove that every old segment has left the network.

| Mechanism | When it applies | State or time retained | Risk it addresses |
| --- | --- | --- | --- |
| `TIME_WAIT` | After a TCP endpoint actively closes and sends the final ACK | Per-connection state is retained according to the TIME_WAIT policy, classically described as `2 × MSL` in the state machine | Re-ACKing a retransmitted FIN and avoiding tuple reuse while old segments may still arrive |
| Quiet time | After startup/recovery when TCP has lost sequence numbers for connections that were not closed | RFC 9293 requires emitting no TCP segments for at least one MSL; for this specification it selects an MSL of two minutes | Preventing newly assigned sequence space from overlapping old segments still in the network |

These waits do not add up to one timer for every connection. TIME_WAIT is state for one connection instance; quiet time is a host-level recovery guard after sequence-state loss. The book uses reboot loss of TIME_WAIT to explain why that state protects a tuple; RFC 9293 states the quiet-time requirement for losing sequence numbers on active connections. The book also notes why explicit startup waits are uncommon: a reboot often takes longer than an MSL, and an application checksum or encryption can detect some corrupted data if an old segment is mistaken for new. Those checks do not restore TCP's lost connection state or make tuple reuse safe. Keeping both accounts side by side prevents the book's historical reboot example from becoming a universal modern startup rule.

## One handshake, two state machines

Assume A uses `192.0.2.10:50000`, B listens on `198.51.100.20:443`, and their illustrative ISNs are 1000 and 7000. Initially there is no payload, TCP Fast Open, loss, or middlebox. The sequence spaces are independent: A's 1000 need not be close to B's 7000.

| Event in order | A's state afterward | New connection's state at B afterward | Relevant sequence space |
| --- | --- | --- | --- |
| A sends `SYN seq=1000` | `SYN_SENT` | Not received yet; listener remains `LISTEN` | SYN occupies A's position 1000 |
| B receives SYN and sends `SYN,ACK seq=7000 ack=1001` | `SYN_SENT` | `SYN_RCVD` | B acknowledges A's SYN; B's SYN occupies position 7000 |
| A receives valid SYN-ACK and sends `ACK seq=1001 ack=7001` | `ESTABLISHED` | `SYN_RCVD` until the ACK arrives | A pure ACK consumes no sequence number |
| B receives valid final ACK | `ESTABLISHED` | `ESTABLISHED` | First data bytes are 1001 from A and 7001 from B |

B's listener remains in `LISTEN` for other connections; `SYN_RCVD`/`ESTABLISHED` describe the new connection rather than converting the listener into one client's socket. Two clients using port 443 have different 4-tuples when their source ports or addresses differ. Under the ordinary sockets model, `accept()` returns a socket for a completed connection; it does not add a fourth handshake message.

Now lose only the final ACK and assume A sends no payload yet. A is `ESTABLISHED`, while B remains `SYN_RCVD`: there is no atomic state change across the network. When B's timer expires, B repeats its SYN-ACK using the **same SYN sequence 7000**, rather than choosing a new ISN for this retry. A acknowledges the repeated SYN-ACK with 7001; B completes when that ACK arrives. A pure ACK has no separate retransmission timer; the repeated SYN-ACK elicits another ACK. If A sends payload with a valid ACK after the pure ACK was lost, that segment can complete B's handshake. Successful `connect()` at A therefore does not prove B's application has called `accept()` or processed a request.

The handshake also prevents an old SYN alone from creating a falsely completed connection: B needs its own SYN sequence acknowledged. It does not cryptographically authenticate a peer against an observer or active attacker. Sections 13.2 and 13.5 of *TCP/IP Illustrated, Volume 1, second edition* describe these mechanisms; [RFC 9293 §3.5](https://www.rfc-editor.org/rfc/rfc9293.html#section-3.5) provides the modern standards cross-check.

## When the two SYNs cross

Simultaneous open creates **one** connection when A actively opens from `A:50000` to `B:443` and B simultaneously opens from `B:443` to `A:50000`, using that same endpoint pair in reverse. Suppose A sends SYN 1000 and B sends SYN 7000 before either receives the other's SYN. Both initially enter `SYN_SENT`; receiving the peer's unacknowledged SYN takes each into `SYN_RCVD`, and each repeats its own SYN with an ACK: A sends `SYN,ACK seq=1000 ack=7001`, B sends `SYN,ACK seq=7000 ack=1001`. Each enters `ESTABLISHED` after receiving the SYN-ACK acknowledging its SYN. A repeated SYN still occupies the same sequence position; appearing twice on the wire does not consume another position.

If A and B instead use separate ephemeral ports to connect to separate listeners at the opposite end, there are two 4-tuples and two connections. That is not simultaneous open. TCP supports simultaneous open; APIs, NATs, and firewalls can complicate deployment, so the idealized trace does not guarantee every system permits it.

## Reading the TCP state diagram

Each endpoint keeps its own state. An arriving segment, an application call, or a timer can move that endpoint to another state, so both ends do not necessarily change state at the same time. RFC 9293 describes ten states for an existing connection and adds `CLOSED` as a conceptual state in which no TCP Control Block (TCB) exists:

| State | What the endpoint is waiting for or doing |
| --- | --- |
| `CLOSED` | No TCB exists, so there is no connection. This is conceptual, not an active connection state. |
| `LISTEN` | The application performed a passive open; the endpoint waits for a SYN from a suitable peer. |
| `SYN_SENT` | The endpoint performed an active open and sent a SYN; it waits for a matching SYN from the peer. |
| `SYN_RCVD` | The endpoint received a SYN, sent a SYN-ACK, and waits for an ACK of its own SYN. |
| `ESTABLISHED` | Both directions are set up and data can be exchanged. |
| `FIN_WAIT_1` | The local application began closing and a FIN was sent; the endpoint awaits the peer's FIN, an ACK of its own FIN, or both. |
| `FIN_WAIT_2` | The local FIN was acknowledged; the endpoint waits for the peer to close its sending direction. |
| `CLOSE_WAIT` | The peer's FIN arrived and TCP acknowledged it; the endpoint waits for its local application to close the remaining sending direction. |
| `CLOSING` | Both sides sent FINs around the same time; the endpoint waits for an ACK of its own FIN. |
| `LAST_ACK` | The peer's FIN arrived, the local application also closed, and the endpoint sent its FIN; it waits for the final ACK. |
| `TIME_WAIT` | The endpoint retains state after closing to handle a repeated FIN and protect the tuple from old segments; the duration is managed by the TCP implementation. |

A common path is `CLOSED → SYN_SENT → ESTABLISHED` for the client and `CLOSED → LISTEN → SYN_RCVD → ESTABLISHED` for the server. If the client actively closes first, it commonly moves through `FIN_WAIT_1 → FIN_WAIT_2 → TIME_WAIT`; a server that receives FIN first commonly moves through `CLOSE_WAIT → LAST_ACK → CLOSED`. Simultaneous close can pass through `CLOSING`, and a combined ACK/FIN segment can skip some intermediate states. These are common paths, not a rule that every connection must visit every state in order. [RFC 9293 §3.3.2](https://www.rfc-editor.org/rfc/rfc9293.html#section-3.3.2) defines the current state machine; the book's diagram also distinguishes typical client and server paths.

## Closing both directions

TCP is full duplex; each direction of the byte stream can end separately. FIN says the sender has no more data in that direction; the peer can ACK and continue sending in the reverse direction. This is a half-close. RST aborts a connection abruptly or reports that no suitable endpoint/listener exists.

Calling `close()` in an application does not necessarily make the peer see EOF immediately if data remains buffered or unsent. Semantics depend on socket options, shutdown, and errors.

A graceful close commonly has four steps: FIN, ACK, FIN in the reverse direction, final ACK. One side's FIN closes only its sending direction; the peer can still send a response before closing its own direction. Both sides can actively open or close simultaneously; the state machine supports these less common cases. RST aborts: queued data may be discarded and the peer sees an error instead of normal EOF. Do not conflate RST and FIN in a capture.

## TIME_WAIT

The actively closing side commonly enters TIME_WAIT to keep old segments from being confused with a new connection using the same tuple and to retransmit the final ACK if needed. TIME_WAIT holds temporary state; a high count may reflect many short connections but is not automatically a leak requiring a kernel safeguard to be disabled.

TIME_WAIT is commonly described as waiting for 2×MSL: if the final ACK is lost, the peer sends FIN again and the endpoint still holding state can ACK it. MSL and TIME_WAIT duration are implementation policies; do not treat a timer or old sysctl name from a book as universal kernel behavior. `SO_REUSEADDR` semantics vary by OS and do not automatically make reusing the same 4-tuple safe. TCP must protect a new connection instance from delayed segments belonging to an old one; timestamps can help distinguish them when protocol conditions permit.

### When can the same 4-tuple be reopened before TIME_WAIT expires?

A new SYN with the same 4-tuple as a connection in TIME_WAIT may be a new attempt, but it may also be a delayed copy of an old SYN. RFC 6191 (BCP 159) describes how to distinguish them using sequence numbers and TCP timestamps. Let `S_old` be the sequence number used by the old incarnation's final FIN in the direction being considered; this is not necessarily the value in the FIN segment's Sequence Number field. `TS_old` is the last timestamp seen in that direction.

| Did the old incarnation use timestamps? | Would the new incarnation negotiate timestamps? | Accept the new SYN when… |
| --- | --- | --- |
| Yes | Yes | The new `TSval` is greater than `TS_old`, or the timestamps are equal and the new ISN is greater than `S_old`. |
| Yes | No | The new ISN is greater than `S_old`. |
| No | Yes | The SYN may be accepted because the new incarnation can use timestamps to distinguish segments. |
| No | No | The new ISN is greater than `S_old`. |

If the applicable condition fails, the recommended algorithm drops the new SYN and keeps the old incarnation in TIME_WAIT. Timestamps count as negotiated only when the incoming SYN carries the option and the responding SYN-ACK would carry it too. If the SYN is dropped, the new opener may retransmit; this does not guarantee immediate reuse. Behavior depends on the TCP stack and how it generates ISNs and timestamps. RFC 9293 points to this timestamp rule, while RFC 6191 gives the detailed algorithm. It is a conditional way for a stack to accept a new incarnation sooner, not a reason to ignore TIME_WAIT or assume `SO_REUSEADDR` makes tuple reuse safe.

### Bind rules and TIME_WAIT reuse are separate

| Mechanism | What it controls | It does not mean… |
| --- | --- | --- |
| `SO_REUSEADDR` | Some local-address checks during `bind()`; on Linux, both the previous and new sockets must set the option. | A 4-tuple protected by TIME_WAIT can be reused safely. |
| `SO_REUSEPORT` | A group of sockets binding the same local address/port under the operating system's rules. | Every port conflict is ignored or old TCP state is replaced. |
| Linux `net.ipv4.tcp_tw_reuse` | Allows TCP to consider reusing a TIME_WAIT socket for a new connection when the protocol permits it. | Every tuple reuse is safe or should be enabled casually. |

The first two socket options control binding; the final sysctl controls a Linux TCP policy. The current [Linux kernel IP sysctl documentation](https://docs.kernel.org/networking/ip-sysctl.html) defines `tcp_tw_reuse` values `0` (disabled), `1` (global enable), and `2` (loopback only), with a default of `2`. `tcp_tw_reuse_delay` defaults to 1000 ms; the reuse threshold is in the `[N, N+1]` ms range so it is never shorter than the configured N. Do not set N below the peer's timestamp clock tick, because PAWS relies on that tick to handle old segments correctly. These are values in the current kernel documentation, not defaults for every release or network namespace; the running kernel's documentation is authoritative. The kernel also advises against changing them without technical guidance. See [the bind and backlog note](../tcp-listen-backlog-accept-queue/) for binding conditions and [the TIME_WAIT assassination note](../tcp-fin-time-wait-and-reset/) for `tcp_rfc1337`, which addresses a different problem.

### Reading the book's bind-and-reuse experiment

In the Chapter 13 experiment, a server restart fails to `bind()` its listening port after an old connection leaves an endpoint in TIME_WAIT, unless the listener sets `SO_REUSEADDR`. Setting the option on the server permits it to bind that port again, but it does not automatically let a client claim the old connection's source port. In the same-host experiment, the client still fails without the option; when both sockets set it, the Linux system used in the book accepts a new connection with the same 4-tuple. The book's tests between Linux and Windows hosts produce different outcomes.

The lesson is to separate two stages: `bind()` asks to reserve a local address/port; `connect()` attempts to establish a connection to a peer. Passing the bind stage does not prove TCP will accept reuse of the old tuple before TIME_WAIT expires. The exact outcomes in the book depend on its Linux/Windows versions and `sock` program; use them to understand the boundary between local binding and TCP's protection, not as guarantees for current operating systems. When diagnosing a real failure, record the local and remote addresses, ports, states, and which call failed. “Address already in use” alone does not identify which layer rejected the attempt.

## Half-open connections and timeouts

One side may believe a connection is open while the other has restarted or lost network access. TCP detects this through timeout/retransmission, keepalive, or an application heartbeat; it cannot instantly detect every unplugged cable. Application deadlines should be shorter than an unbounded wait.

If a peer has forgotten the connection (for example, after reboot), the next data segment commonly receives RST because no matching state remains. RST sent to a port without a listener is also how TCP reports connection refused; this differs from UDP, where a closed port is commonly reported through ICMP. A spoofed reset can interrupt a connection if it matches the tuple and passes sequence/window checks, so stacks apply stricter validation. TLS protects payload but does not prevent every TCP-layer DoS.

TIME-WAIT Assassination can occur when an old segment makes an endpoint in TIME_WAIT send a current ACK to a peer that has discarded its state; the peer replies with RST, and the endpoint may delete TIME_WAIT early. [RFC 1337](https://www.rfc-editor.org/rfc/rfc1337.html) discusses keeping state through this reset; see the [TIME_WAIT and RST trace](/en/notes/network/tcp-fin-time-wait-and-reset/) for the full sequence and the limits of the remedy.

## Attacks on connection management

A SYN flood sends many incomplete handshakes to exhaust state or queue space reserved for SYN_RCVD. SYN cookies let a server defer allocating state until the client ACKs the SYN-ACK; this reduces pressure but does not stop every flood and trades off some options. Rate limiting, spoofed-source filtering at the edge, adequate capacity, and queue monitoring still matter.

An attacker may also forge SYN/RST/ACK segments to disrupt a connection if it guesses the 4-tuple and a valid sequence/window. Hard-to-predict ISNs, strict RST checks, TCP-AO where supported, and contextual ICMP filtering reduce risk. TCP-AO requires shared keys managed outside the mechanism; TLS encrypts/authenticates the application stream but cannot stop queue exhaustion or link disruption.

## Summary

- The handshake exchanges ISNs and establishes state/options.
- FIN closes one direction; TCP supports half-close.
- RST resets abruptly; timeouts handle an unresponsive peer.
- TIME_WAIT protects tuple and ACK correctness; it is not necessarily a leak.
- Connection state lives at both endpoints, while middleboxes may expire state earlier.

## Change one handshake or TIME_WAIT condition

**1. The final ACK is lost and no payload follows. Should both A and B remain SYN_RCVD until retry?** No. A received a valid SYN-ACK and entered ESTABLISHED; B has no confirmation that its own SYN arrived and remains SYN_RCVD. The repeated SYN-ACK and another ACK repair this temporary asymmetry.

**2. A sends 40 data bytes immediately after the handshake. Is its next sequence 1041 or 1042?** It is 1041: SYN occupies 1000, payload occupies `[1001,1041)`, and the pure ACK consumes nothing. A FIN following that payload uses sequence 1041 and is acknowledged with 1042.

**3. A opens `A:50000→B:443`, and B opens `B:50000→A:443`. Is this one simultaneous-open connection?** No. Different endpoint pairs create two connection attempts; each side needs a suitable listener at port 443. Changing SYN order does not merge two 4-tuples.

**4. The old and new incarnations both negotiate timestamps; `TS_old=500`, `S_old=8000`. The new SYN has `TSval=500`, `ISN=8100`. Can the endpoint in TIME_WAIT accept it?** Yes, under RFC 6191: because the timestamp ties, the algorithm checks the secondary condition, and `8100 > 8000`. If `TSval=499`, this condition is not met even if the ISN is larger; the SYN is dropped and the old state remains in TIME_WAIT.

**5. Is advancing an ISN with a clock alone enough to resist sequence-number guessing?** No. The counter advances over time, but an off-path attacker may still predict the next value; the keyed pseudorandom component in the current formula addresses that goal. Neither goal replaces cryptographic authentication.

**6. A host reboots before the MSL expires, has lost its TIME_WAIT TCB, and wants to reuse the same four-tuple. Does choosing a new ISN guarantee that old segments cannot be accepted as new data?** No. The host has lost the state and timer that retained information about the old connection; if an old segment is still in the network and the new sequence space overlaps, the peer may confuse the two incarnations. Quiet time is a recovery wait after sequence-state loss, not a new TIME_WAIT for each socket.

**7. A Linux application sets `SO_REUSEADDR` and wants to reopen a connection with the same 4-tuple while it is in TIME_WAIT. Does that option alone permit and guarantee safe reuse?** No. `SO_REUSEADDR` relaxes some `bind()` rules; it does not bypass TCP's sequence-space protection. `tcp_tw_reuse` is a separate, conditional TCP policy; consult the documentation for the exact kernel and do not enable it merely to avoid TIME_WAIT.

## Read next

When segments are lost or delayed, TCP estimates RTT and retransmits using timeout and SACK mechanisms.
