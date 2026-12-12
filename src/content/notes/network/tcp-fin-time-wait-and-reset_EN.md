---
title: "Closing a TCP Connection: FIN, TIME_WAIT, and RST"
category: "Network"
tags: ["network", "tcp", "connection"]
description: "Trace TCP half-close, the closing handshake, TIME_WAIT, and reset to understand why a port may not be reusable immediately."
updated: 2026-10-29
translationKey: "network/tcp-fin-time-wait-and-reset"
---

TCP is full-duplex: each direction of the byte stream can end independently. FIN says that the sender has no more data to send in that direction; ACK acknowledges bytes or FIN. Since the two directions close independently, a normal connection close usually takes several steps.

## FIN and half-close

After sending FIN, an endpoint can still receive data from the other direction. An application may use a half-close to say “I have finished sending the request” while continuing to read the response. The kernel keeps state until the other direction closes or a timeout expires.

## Follow a finished request while the response continues

Assume an illustrative protocol uses EOF to mark the end of a request. Both endpoints are ESTABLISHED; A has sent all 40 bytes `[1001,1041)`, B has received them contiguously and has sent no payload, so B's next data sequence is 7001. Small numbers keep the arithmetic readable. Initially there is no loss, reordering, or TLS; real protocols may use explicit lengths or framing instead of EOF.

A calls `shutdown(fd, SHUT_WR)` to stop sending while retaining the socket for reads. In A→B's direction, FIN follows the 40 bytes and occupies sequence 1041. B→A still has its own sequence space starting at 7001.

| Event that has occurred | A's state | B's state | Application meaning |
| --- | --- | --- | --- |
| A sends `FIN,ACK seq=1041 ack=7001` | `FIN_WAIT_1` | `ESTABLISHED` before receiving FIN | A sends no further payload in this direction |
| B receives FIN and sends `ACK seq=7001 ack=1042` | `FIN_WAIT_1` before receiving ACK | `CLOSE_WAIT` | B reads the 40 bytes then EOF; it can still send a response |
| A receives ACK 1042 | `FIN_WAIT_2` | `CLOSE_WAIT` | A's FIN was acknowledged; B has not sent FIN |
| B sends 200 bytes `[7001,7201)`; A receives and ACKs 7201 | `FIN_WAIT_2` | `CLOSE_WAIT` | A can read the response after stopping its sends |
| B finishes sending and emits `FIN,ACK seq=7201 ack=1042` | `FIN_WAIT_2` before receiving FIN | `LAST_ACK` | B awaits acknowledgment of its own FIN |
| A receives FIN and sends `ACK seq=1042 ack=7202` | `TIME_WAIT` | `LAST_ACK` before receiving ACK | A reads any buffered response bytes, then EOF |
| B receives ACK 7202 | `TIME_WAIT` | `CLOSED` | B releases connection state |
| The valid TIME_WAIT interval expires | `CLOSED` | `CLOSED` | A releases the old connection's protective state |

Two WAIT names are easy to confuse. **CLOSE_WAIT** means the endpoint received FIN and is waiting for its local application to finish sending; **FIN_WAIT_2** means the endpoint sent FIN, that FIN was acknowledged, and the peer's FIN is still awaited. B need not send FIN immediately after receiving A's FIN. Remaining in CLOSE_WAIT while finishing the response is valid. Forgetting cleanup afterward can retain descriptors and resources for a long time; increasing backlog does not repair this lifecycle bug.

FIN marks an ordered end of a byte stream; it does not prove request processing or commit. B's TCP can send `ACK=1042` before B's application reads the request. Stream-socket EOF does not discard preceding buffered bytes: the application reads those bytes first. Calling `close()` and discarding the descriptor does not give the caller the same continued-read capability as `shutdown(SHUT_WR)`; unread data, linger, and abort behavior also depend on API/OS. Do not mechanically apply a raw TCP half-close to TLS: TLS has its own closing rules.

The trace follows §§13.2.1 and 13.5 of *TCP/IP Illustrated, Volume 1, second edition*, cross-checked with [RFC 9293 §3.6](https://www.rfc-editor.org/rfc/rfc9293.html#section-3.6). States belong to individual endpoints, rather than being one synchronized value for the whole connection.

## TIME_WAIT

The endpoint that actively closes usually enters TIME_WAIT so it can acknowledge a retransmitted FIN and ensure old segments are not mistaken for a new connection using the same tuple. The duration depends on the TCP implementation. Many TIME_WAIT sockets do not necessarily indicate a leak; examine new-connection rate, tuple reuse, ephemeral ports, and server state.

### If the final ACK is lost

Lose only `ACK=7202` in the trace. A has entered TIME_WAIT, but B remains LAST_ACK. B still has a timer for unacknowledged FIN 7201; expiry makes it retransmit that same FIN. A retains enough state to recognize it and send ACK 7202 again. The final ACK does not have an independent retransmission timer: **a retried FIN elicits a new ACK**. This is one reason TIME_WAIT outlives the application's close.

TIME_WAIT has two distinct purposes: retaining context to complete a close when FIN/ACK is lost, and preventing delayed old-connection segments from entering a new connection with the same 4-tuple. Many TIME_WAIT connections involving port 443 therefore do not block all connections to that port: examine both endpoint addresses/ports and OS binding rules. Early-reopen exceptions must distinguish sequence numbers/timestamps across incarnations; SO_REUSEADDR alone does not establish safety.

`tcp_fin_timeout` is a Linux setting for orphaned connections in FIN_WAIT_2; the current kernel documentation lists a 60-second default. It does not set TIME_WAIT duration. These states have different purposes and termination conditions; inspect the state with `ss -tan` rather than inferring a timeout from a parameter name. [Linux IP sysctl documentation](https://docs.kernel.org/networking/ip-sysctl.html#tcp-fin-timeout).

### TIME_WAIT assassination: where does the reset come from?

TIME_WAIT also keeps a barrier against old segments entering a new incarnation of the same 4-tuple. A delayed segment can make that barrier disappear early through an unexpected exchange:

| Step | State and segment | What happens |
| --- | --- | --- |
| 1 | A has completed closing and is in TIME_WAIT; A's next sequence is `K`, and the next byte it expects from B is `L`. B has discarded the connection and is CLOSED. | A still has state during the wait; B does not. |
| 2 | A delayed segment from the old incarnation reaches A, for example `SEQ=L−100, ACK=K−200`. | The old sequence/ACK do not match current state. A replies with a current ACK, `SEQ=K, ACK=L`. |
| 3 | B receives A's ACK while CLOSED. | B has no connection state, so it sends an RST. This is a new reset triggered by the delayed segment, not necessarily an old RST drifting through the network. |
| 4 | The RST reaches A before TIME_WAIT expires. | If A's TCP deletes the state in response, TIME_WAIT ends early. This is called **TIME-WAIT Assassination** (TWA). |

If the system reopens the same 4-tuple before old segments expire and the two incarnations' sequence spaces overlap, a delayed segment may be mistaken for current data, desynchronize the endpoints, or make the new connection fail. Those outcomes need these conditions; they do not happen to every connection that enters TIME_WAIT.

[RFC 1337](https://www.rfc-editor.org/rfc/rfc1337.html) is Informational, not a TCP standard. It analyzes three remedies; PAWS helps but does not by itself solve every TWA hazard. An old segment can arrive within the same timestamp tick, while an ACK generated by a TIME_WAIT endpoint carries a current timestamp and may pass PAWS in the next incarnation. Challenge-ACK rules for RSTs on synchronized connections should not automatically be assumed to govern the TIME_WAIT path.

| Remedy discussed in RFC 1337 | What it protects | Limit to keep in mind |
| --- | --- | --- |
| **F1 — Ignore RSTs in TIME_WAIT.** | Keep state for the full protective interval; under the full `2×MSL` model analyzed by the RFC, this avoids all three hazards: old data accepted (H1), sequence/ACK desynchronization (H2), and a new connection killed by an old segment (H3). The RFC presents this as the simplest short-term approach. | RFC 9293 §3.10.7 describes a valid RST as moving the endpoint to CLOSED; RFC 1337 analyzes the risk and proposes different handling. This is an implementation choice, not uniform behavior across all stacks. |
| **F2 — Ignore RSTs only until PAWS can distinguish timestamps.** | If both endpoints negotiated timestamps and both clocks have advanced, PAWS can reject old data and prevent H1. | An ACK freshly generated by TIME_WAIT may carry a new timestamp, so an old ACK can pass PAWS in the new incarnation; H2/H3 can remain. The reasoning also assumes timestamp clocks keep advancing across connections and a host waits through quiet time after a crash if reboot can reset the clock. This is only a partial remedy. |
| **F3 — Expand sequence numbers to 64 bits with suitable parameter changes.** | The RFC raises this as a research possibility for keeping the new incarnation's sequence space from overlapping the old one. | It does not prevent TIME_WAIT from being deleted early; it aims to make old segments fail to match a new connection. This is a protocol-change proposal in RFC 1337, not something current 32-bit TCP applies automatically. |

RFC 1337 considers F1 the best short-term choice of the three; F2 is only partial, while F3 requires a major protocol change. These are not three application switches to enable at will. RFC 9293's state table still describes RST processing by state; a specific stack may add policy such as Linux `tcp_rfc1337`.

**Linux version-specific detail:** in upstream v6.12 source, `net.ipv4.tcp_rfc1337=1` preserves TIME_WAIT when a valid in-window RST arrives; value `0` takes the branch that deletes the state. That implements the RFC 1337 protection, but it contradicts the “If unset...” sentence on the current IP sysctl documentation page. Because the documentation and source disagree, do not infer behavior from that sysctl sentence alone: check the running kernel and its matching source version. [Linux v6.12 source](https://github.com/torvalds/linux/blob/v6.12/net/ipv4/tcp_minisocks.c#L176-L201), [kernel IP sysctl documentation](https://docs.kernel.org/networking/ip-sysctl.html#tcp-rfc1337).

### If both endpoints close together

Consider another run: A has sent 40 bytes, B has sent 200 bytes, and both remain ESTABLISHED with next sequences A=1041/B=7201. Let both send FIN before receiving their peer's FIN. Both move ESTABLISHED→FIN_WAIT_1. Neither FIN acknowledges the other's FIN yet; receiving the crossed FIN makes each send an ACK and enter **CLOSING**, because its local FIN remains unacknowledged. Receipt of the ACK for its own FIN takes each endpoint to TIME_WAIT. Both ends in TIME_WAIT is valid.

If the peer's FIN also acknowledges the local FIN, FIN_WAIT_1 can transition directly to TIME_WAIT. Segment order and flags determine the path; a connection need not visibly pass through FIN_WAIT_2 and CLOSING as consecutive stages. ACK and FIN can also be combined, so “four closing packets” is a common trace rather than a packet-count invariant.

## RST

A valid RST can abort a connection immediately; it commonly appears when no listener exists on a port, an application aborts, or the receiver no longer has the corresponding connection. RST differs from FIN: FIN is an orderly close, while reset says not to continue the stream. Firewalls and middleboxes can also send RST, so packet captures at both endpoints help identify its source.

A valid RST does not perform the normal FIN/ACK closing exchange, and RST itself is not acknowledged/retransmitted like data. Seeing an RST flag does not prove the peer accepted the reset. Checks depend on state: a reset responding to SYN must acknowledge that SYN; with the RFC 5961 protection described in [RFC 9293 §3.10.7.4](https://www.rfc-editor.org/rfc/rfc9293.html#section-3.10.7.4), an RST exactly at `RCV.NXT` resets immediately, an in-window RST at another position elicits a challenge ACK, and an out-of-window RST is discarded. This validates a control segment rather than cryptographically authenticating it.

Half-open also differs from half-close: after B reboots and forgets a connection, A may remain ESTABLISHED; its next packet reaching B may receive RST because the connection no longer exists there. If the path silently drops packets instead, A has no RST and must rely on retries/deadlines. These produce different application symptoms.

Use `ss -tan state time-wait` to view TIME_WAIT sockets and `ss -ltnp` to view listeners. Application logs alongside a packet capture can show whether the peer, process, or network closed the connection.

## Reason from the state

**1. A shows FIN_WAIT_2 and B shows CLOSE_WAIT while B computes a response. Is the SYN handshake unfinished?** No. The connection was established and A half-closed; A's FIN has been acknowledged. B→A remains open. Examine B's application progress/cleanup rather than changing SYN backlog.

**2. B's FIN reaches A before the last 100 response bytes. May A report EOF before those bytes?** No. FIN follows the data in sequence space. A must fill the gap before delivering a contiguous stream and EOF; missing data may be retransmitted. FIN does not permit skipping loss.

**3. B received a request and committed work, but A receives RST instead of the response. Can A assume the work never happened and retry freely?** No. RST reports connection failure, not rollback of completed work. Retry needs application rules such as request IDs/idempotency or querying the result. TCP ACK/FIN/RST do not acknowledge a transaction.

**4. Why can an invalid old segment still make TIME_WAIT disappear early?** A replies to it with a current ACK; the peer, having discarded its state, may send an RST. Whether that RST deletes TIME_WAIT before its timer expires depends on the TCP implementation's TIME_WAIT handling.

**5. Why does waiting for timestamp clocks to advance and then relying on PAWS still leave some TWA risk?** PAWS can reject old data, but the TIME_WAIT endpoint's new ACK in response carries a current timestamp. That ACK may reach the new incarnation and pass PAWS, leaving H2/H3 possible.

## Further reading

After a connection is established, keepalive and application timeouts affect how quickly a lost peer is detected.
