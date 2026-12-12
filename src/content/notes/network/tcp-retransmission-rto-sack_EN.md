---
title: "TCP retransmission, RTO, and SACK"
category: "Network"
tags: ["network", "tcp", "retransmission", "sack"]
description: "Understand RTT estimation, timeouts, fast retransmit, duplicate ACKs, and selective acknowledgment."
sources:
  - title: "Computing TCP's Retransmission Timer"
    url: "https://www.rfc-editor.org/rfc/rfc6298.html"
  - title: "TCP Selective Acknowledgment Options"
    url: "https://www.rfc-editor.org/rfc/rfc2018.html"
  - title: "An Extension to the Selective Acknowledgment (SACK) Option for TCP"
    url: "https://www.rfc-editor.org/rfc/rfc2883.html"
  - title: "The Eifel Detection Algorithm for TCP"
    url: "https://www.rfc-editor.org/rfc/rfc3522.html"
  - title: "Forward RTO-Recovery (F-RTO)"
    url: "https://www.rfc-editor.org/rfc/rfc5682.html"
  - title: "Using TCP DSACKs to Detect Spurious Retransmissions (RFC 3708)"
    url: "https://www.rfc-editor.org/rfc/rfc3708.html"
  - title: "The Eifel Response Algorithm for TCP (RFC 4015)"
    url: "https://www.rfc-editor.org/rfc/rfc4015.html"
  - title: "TCP NewReno Modification to TCP's Fast Recovery Algorithm"
    url: "https://www.rfc-editor.org/rfc/rfc6582.html"
  - title: "Improving TCP's Robustness to Blind In-Window Attacks (RFC 5961)"
    url: "https://www.rfc-editor.org/rfc/rfc5961.html"
  - title: "Low-Rate TCP-Targeted Denial of Service Attacks (The Shrew Attack)"
    url: "https://doi.org/10.1145/863955.863966"
  - title: "Conservative SACK Loss Recovery (RFC 6675)"
    url: "https://www.rfc-editor.org/rfc/rfc6675.html"
  - title: "RACK-TLP Loss Detection (RFC 8985)"
    url: "https://www.rfc-editor.org/rfc/rfc8985.html"
  - title: "ip-tcp_metrics(8), iproute2"
    url: "https://man7.org/linux/man-pages/man8/ip-tcp_metrics.8.html"
updated: 2026-10-29
translationKey: "network/tcp-retransmission-rto-sack"
---

Packets can be lost, duplicated, or arrive out of order. TCP must decide when to retransmit so that it recovers from loss without sending again too early. The decision uses observed RTT and ACK feedback.

This note follows §14.2 and §§14.5–14.11 of *TCP/IP Illustrated, Volume 1, second edition*, then cross-checks loss recovery against current RFCs. We move from cumulative ACK and SACK through reordering, duplication, destination metrics, repacketization, and attacks on the timer. Byte-range examples show how a sender infers gaps from feedback rather than directly observing a lost packet. Review [TCP byte-stream service](/en/notes/network/tcp-service-byte-stream/) if needed; detailed estimator calculations are in [RTT estimation and RTO](/en/notes/network/tcp-rtt-estimation-rto/).

## RTT and retransmission timeout

The sender measures round-trip time (RTT) for acknowledged data. After the first sample `R`, the algorithm recommended by RFC 6298 sets `SRTT = R`, `RTTVAR = R/2`, then computes `RTO = SRTT + max(G, 4 × RTTVAR)`, where `G` is clock granularity. For example, `R = 100 ms` gives `300 ms` from the formula, but the RFC recommends rounding an RTO below `1 s` up to at least `1 s` to avoid retransmitting too early. Stacks may use additional algorithms or implementation-specific behavior.

For a later sample `R′`, `RTTVAR` is updated from the difference between the new sample and the old `SRTT`, then `SRTT` is smoothed toward the new sample. After a timeout, the sender doubles the RTO (backs off), usually up to a cap. RTO therefore reflects both latency and variation, not one global constant.

Karn's algorithm avoids using an ambiguous RTT sample from a retransmitted segment, because an ACK does not reveal which copy arrived. TCP timestamps can improve some measurements and distinctions, depending on implementation.

## Timeout and fast retransmit

If no ACK arrives before the RTO expires, the sender retransmits and usually reduces its sending rate. If a receiver gets bytes beyond a gap, it can send duplicate ACKs indicating the next sequence number it still needs. Several duplicate ACKs can trigger fast retransmit before a timeout.

Read duplicate ACKs in context: an ACK with the same number but a changed receive window may be a window update, not a loss signal. A receiver often ACKs immediately when an out-of-order segment arrives. The sender waits for a threshold of duplicate ACKs before inferring a gap because reordering can also produce them. RFC 5681 describes fast retransmit after three duplicate ACKs; a TCP stack can adjust the trigger as part of its recovery method. Fast retransmit usually accompanies a congestion response; which data to resend and whether to send more belongs to the recovery and congestion-control algorithms.

With NewReno, a TCP recovery variant that does not require SACK, a partial ACK during recovery indicates that the next gap remains; the sender may retransmit the next missing segment without leaving recovery. Not every TCP variant handles partial ACKs identically. An RTO is usually more severe than duplicate ACKs because the sender has received no sign of progress.

Reordering can look like loss and cause unnecessary retransmission. Duplicate SACK (DSACK) and undo algorithms can help identify some spurious retransmissions, depending on the stack.

## SACK

A cumulative ACK identifies the next contiguous byte the receiver needs. Selective Acknowledgment reports other blocks already received, helping the sender retransmit only the missing range instead of everything after the cumulative ACK. SACK is negotiated when the connection opens.

The receiver usually puts the newest block at the start of its SACK list and repeats older blocks so the information remains useful if an earlier ACK was lost. The sender must maintain its own map of SACKed bytes and implement selective repeat; merely receiving a SACK option does not guarantee effective recovery. SACK blocks are advisory: a receiver may renege on out-of-order data, so the sender must not free retransmission data based only on SACK; the cumulative ACK must pass those bytes. After an RTO, the sender becomes cautious and may discard its previous SACK knowledge until the receiver reports it again.

DSACK extends SACK to report a duplicate byte range, including one below the cumulative ACK. The sender can use DSACK to infer duplicated packets, reordering, or an unnecessary retransmission, but the information appears in one ACK and may itself be lost.

## Track two holes using byte ranges

Assume both peers exchanged SACK-Permitted in SYN, the receiver has enough buffer space, the window stays unchanged, and no ACKs are lost. The sender transmits eight 1000-byte segments, A `[1001,2001)` through H `[8001,9001)`. `[a,b)` includes a and excludes b. B and D are lost; the other segments arrive in order. The receiver immediately acknowledges each out-of-order arrival to report the gap.

| Segment just received | Cumulative ACK | SACK blocks, newest first | What the sender learns from the ACK |
| --- | --- | --- | --- |
| A `[1001,2001)` | 2001 | None | The prefix through byte 2000 is contiguous |
| C `[3001,4001)` | 2001 | `[3001,4001)` | B is missing; C is buffered |
| E `[5001,6001)` | 2001 | `[5001,6001)`, `[3001,4001)` | Two holes precede received data: B and D |
| F `[6001,7001)` | 2001 | `[5001,7001)`, `[3001,4001)` | E/F merge into a contiguous block |
| G, then H | 2001 | `[5001,9001)`, `[3001,4001)` | Data beyond both holes continues to arrive |
| Retransmitted B `[2001,3001)` | 4001 | `[5001,9001)` | The prefix now includes C; D is still missing |
| Retransmitted D `[4001,5001)` | 9001 | No out-of-order block needed | The whole prefix through byte 9000 is contiguous |

After C, the ACK remains 2001: the receiver cannot deliver a contiguous byte stream past B to the application even though C is buffered. After F, `[5001,7001)` contains the 2000 bytes of E and F; it does not include byte 7001. The sender accumulates ranges in a **scoreboard** to remember SACKed data and holes rather than treating the latest SACK option as the receiver's entire state.

Learning about two holes does not permit retransmitting both immediately after E's ACK. The sender still needs evidence of loss and permission under its congestion window. With a threshold of three in the conservative SACK method of [RFC 6675](https://www.rfc-editor.org/rfc/rfc6675.html#section-4), E/F provide only 2000 SACKed bytes above D; after G, that becomes 3000 bytes, exceeding `(3−1)×1000`. D now meets that method's byte-count loss criterion even before the ACK of retransmitted B returns. This explains how multiple holes can be repaired within one RTT; it does not mandate one transmission schedule for every trace.

Disable SACK and use NewReno instead. Duplicate ACKs remain at 2001 and cannot describe D initially. Once B arrives, ACK 4001 is a **partial ACK** relative to recovery point 9001, the next byte after the data sent when recovery began. NewReno stays in recovery and retransmits D; ACK 9001 then covers the recovery point. Waiting for feedback from B's repair to learn the next hole costs an additional feedback round compared with a sender that has enough SACK evidence and permission to send both repairs earlier.

### What changes if an ACK is lost?

Suppose C's ACK reporting `[3001,4001)` is lost. E's ACK repeats C's block alongside E's, allowing the sender to learn it again. Pure ACKs have no independent retransmission mechanism; repeated information makes feedback more resilient. Option space is finite, however: SACK uses `2 + 8×n` bytes for n blocks, allowing at most four in the 40-byte TCP option area; timestamps and padding usually leave room for three. A block missing from a later ACK does not prove the receiver discarded it.

Even with C/E/F/G/H SACKed, the sender retains their data until the cumulative ACK covers it. If a receiver under memory pressure reneges on out-of-order data, the sender still has a copy for recovery. SACK helps select data to avoid retransmitting; the cumulative ACK permits releasing the corresponding retransmission buffer. The costs include sender buffers and scoreboard state, receiver out-of-order buffers, and option bytes on the wire.

## How does the sender choose the next segment?

The scoreboard answers, “Which bytes has the receiver reported?” The sender still needs to answer two more questions: “Which bytes have enough evidence to be considered lost?” and “Is there room left in the congestion window?” [RFC 6675 §4](https://www.rfc-editor.org/rfc/rfc6675.html#section-4) describes one conservative way to connect those steps. It is a specific recovery algorithm; TCP stacks may use another algorithm or combine SACK with a different loss detector.

### State the sender tracks

| State | Meaning during recovery |
| --- | --- |
| `HighACK` | The highest byte cumulatively acknowledged; the next unacknowledged contiguous byte lies beyond this point. |
| `HighData` | The highest sequence-numbered byte the sender has transmitted. |
| `HighRxt` | The highest sequence point retransmitted in the current recovery phase. |
| `RecoveryPoint` | The data boundary saved on entry to recovery; recovery ends when the cumulative ACK passes it. |
| `Pipe` | An estimate of bytes still in flight, including retransmitted copies the algorithm counts as in flight. It is an estimate, not a packet counter inside routers. |
| `RescueRxt` | Remembers the last tail-rescue retransmission so the sender does not repeat rescue sends within one recovery phase. |

On an ACK, `Update` merges both the cumulative ACK and SACK blocks into the scoreboard. The sender retains SACKed payload in its retransmission buffer until a cumulative ACK passes those bytes, because the receiver may renege. Then `IsLost(x)` considers byte `x` lost if at least `DupThresh` discontiguous SACKed ranges lie above it, or if more than `(DupThresh − 1) × SMSS` bytes above it have been SACKed. With `DupThresh = 3` and `SMSS = 1000`, the byte-count condition is **more than** 2000 bytes, not exactly 2000. [RFC 6675 §§3–4](https://www.rfc-editor.org/rfc/rfc6675.html#section-3) describes scoreboard marking and loss calculations.

`SetPipe` scans from `HighACK` to `HighData` to estimate the bytes still in flight: an unsacked byte not yet declared lost is counted; if the byte is at or below `HighRxt`, the rule also counts the retransmission. For example, A `[1001,2001)` is unsacked and does not yet meet `IsLost`, but later data has been SACKed. If `NextSeg` retransmits A using fallback rule 3 and updates `HighRxt`, the next `SetPipe` counts A's 1000 original bytes (still not declared lost) plus 1000 retransmitted bytes, for a total of 2000. `Pipe` can be above or below the actual amount of data in the network; it is a conservative sending aid when ACK/SACK feedback is delayed.

### What does `NextSeg` prioritize?

When there is room to send, `NextSeg` looks for up to one segment of `SMSS` bytes, in this priority order:

| Order | Data selected | Why |
| ---: | --- | --- |
| 1 | The lowest unsacked hole already meeting `IsLost`, not yet retransmitted, and below the most recent SACKed data. | Strongest loss evidence; retransmit it first. |
| 2 | Previously unsent data, if the receiver's advertised window permits it. | Keep the connection moving when new data is available and no more certain hole takes priority. |
| 3 | An unsacked hole below later SACKed data that has not yet met the `IsLost` threshold. | It may keep the ACK clock moving, but confidence is lower; a reordered original may make the retransmission a duplicate. |
| 4 | One rescue segment containing the highest outstanding unsacked byte, at most once per recovery phase. | Helps keep the ACK clock alive after tail loss; it is not proof that the segment was lost. |

If none applies, `NextSeg` reports that there is nothing to send. This is why the sender does not simply retransmit every SACK hole as soon as it sees one: it ranks candidates by confidence, may send new data, and only then uses last-resort retransmissions. Both retransmissions and new data still need receiver-window permission and a budget of `cwnd - Pipe`.

### One recovery phase

1. The sender enters recovery after enough duplicate ACKs, or when the SACK scoreboard provides enough evidence that the byte after `HighACK` was lost.
2. It saves `RecoveryPoint`, reduces its window according to the active congestion-control rule, and retransmits the first missing segment.
3. For each later ACK that has not passed `RecoveryPoint`, it updates the scoreboard and recomputes `Pipe`. When at least one `SMSS` remains in `cwnd - Pipe`, it calls `NextSeg`.
4. Each sent segment changes state: a retransmission advances `HighRxt`; new data advances `HighData`; either increases `Pipe` by the bytes sent. The loop stops when the budget is full or `NextSeg` finds no data.
5. When the cumulative ACK passes `RecoveryPoint`, the sender exits recovery. Scoreboard information beyond the new ACK may still matter for outstanding data.

In the A–H trace above, once G arrives, D exceeds the byte-loss threshold: `[5001,8001)` contains 3000 bytes, more than 2000. If `cwnd - Pipe` has room, `NextSeg` can choose D before new data. If the window has no room, the sender must wait for ACK/SACK feedback to reduce `Pipe`; “knowing D was lost” does not create permission to send. This is the boundary between **loss detection** and **rate control**.

### An RTO changes how SACK is used

A timeout can mean that the receiver discarded previously SACKed data to free memory. Under the RFC 6675 recovery path, the sender does not use old SACK information to decide which bytes to retransmit after an RTO; it retransmits the needed data and can then use newly received SACK information. If an RTO occurs during recovery, it saves a new `RecoveryPoint` and does not start another recovery phase before the cumulative ACK catches up to that boundary. The RFC does not define `NextSeg` for recovery after an RTO.

RFC 6675 §§5.1 and 6 also discuss timer interaction: the RFC 6298 approach restarts RTO when the cumulative ACK advances; an implementation may choose a more conservative variant that rearms the timer on each retransmission during recovery. That choice can avoid unnecessary timeout retransmissions when recovery across several holes lasts a long time, but it is not one mandatory rule for every stack.

## Current loss detection and recovery

The ACK number alone is not enough to decide whether an ACK carries feedback about out-of-order data. [RFC 6675 §2](https://www.rfc-editor.org/rfc/rfc6675.html#section-2) allows an ACK carrying previously unacknowledged and un-SACKed bytes to contribute feedback even if it also changes the window or advances the cumulative ACK. A pure window update with no new SACKed bytes is a different case. When reading a capture, inspect the cumulative ACK, SACK blocks, and sender state instead of counting lines with identical ACK numbers.

A TCP stack can use RACK-TLP as specified by [RFC 8985](https://www.rfc-editor.org/rfc/rfc8985.html#section-3). RACK is a time-based loss detector that uses ACK feedback; TLP actively asks for another ACK when the flight may have lost data near its tail. To follow this RFC, the sender needs SACK and must record the latest transmission time for each segment. The clock granularity must be finer than one quarter of the connection's minimum RTT. These timestamps are local sender state, not values from the on-wire TCP Timestamps option.

### RACK infers loss from transmission times

Whenever it sends new data or retransmits, the sender records `xmit_ts` for the corresponding range. When ACK/SACK feedback reports a segment delivered, the sender identifies the most recently delivered segment in transmission order; when multiple sends share a timestamp, the RFC uses sequence space to break the tie. If the delivered segment was sent after an undelivered segment, the older segment may have been lost or merely reordered. RACK therefore does not decide from order alone: it also waits for a **reordering window** so a late packet has time to arrive. Segments in one TCP Segmentation Offload aggregate may share a timestamp; in that case RACK can mark the whole aggregate lost.

The rule to remember is: **first get evidence that later-sent data arrived, then ask whether the older range has waited long enough**. RFC 8985 expresses the condition using transmission time, the latest RTT, and the reordering allowance:

```text
a later-sent segment has been delivered
and
old segment's send time + latest RTT + reo_wnd ≤ now
```

`reo_wnd` is the time budget for reordering. Before reordering has been observed, the RFC allows a zero initial window in specified situations—for example, after at least three SACKed segments since the previous recovery, or while the sender is already in recovery. Otherwise it should start at a small fraction of the RTT, or zero if no RTT estimate is available. A small window detects loss quickly but makes it easier to retransmit a packet that is merely late.

The sender may receive DSACK after retransmitting a range that the receiver had already received. That is evidence that the reordering window may be too small. RACK grows `reo_wnd` for each round that sees DSACK: after N such rounds, the algorithm sets it to `(N + 1) × min_RTT / 4`, capped at SRTT. The enlarged value persists for up to 16 loss recoveries, then resets to `min_RTT / 4` so old reordering does not slow every later recovery indefinitely. DSACK therefore helps the sender learn from reordering, but does not prove where packet reordering occurred.

### Follow a range from ACK to retransmission

Suppose the sender sends three consecutive segments, each carrying 1,000 bytes:

| Segment | Byte range | Send time | Result |
| --- | --- | ---: | --- |
| A | `[1001,2001)` | 0 ms | No ACK/SACK for A yet |
| B | `[2001,3001)` | 1 ms | Receiver gets B and SACKs it |
| C | `[3001,4001)` | 2 ms | Not needed for this inference |

An ACK carrying SACK for B proves that data sent after A arrived, but does not prove A was lost: A may be reordered. Assume the latest measured RTT is 40 ms and `reo_wnd = 10 ms`. When B's ACK returns at about 41 ms, the loss condition for A is not yet met; the sender arms a reordering timer to check again after the remaining wait. At about 50 ms, if A still has not been ACKed/SACKed, RACK can mark it lost and put it into recovery. If the original A arrives before then, the ACK fills the gap and the sender need not retransmit A.

RACK records the time of the **most recent transmission**, including retransmissions. If A's retransmission is also lost, an ACK for data sent later can still help RACK detect that the retransmission has waited long enough. This is a key reason RACK can detect lost retransmissions; a classic duplicate-ACK counter does not provide that evidence by itself.

### TLP asks for ACK feedback at the tail

RACK can infer loss only when ACK/SACK provides enough information. If data at the end of a flight is lost and no later segment can generate feedback, the sender may remain silent until RTO. A Tail Loss Probe (TLP) sends one probe before that point to give the receiver a chance to reply with an ACK. The probe does not itself prove which range was lost; the ACK it solicits supplies evidence to RACK.

Under RFC 8985 §7, PTO is normally `2 × SRTT`. With no SRTT estimate, it should be one second. When exactly one segment is in flight, an implementation may add `TLP.max_ack_delay` to allow for a delayed ACK. If the RTO is due earlier than the computed PTO, the probe is scheduled for the RTO time. The sender normally starts or restarts PTO after sending new data or receiving a cumulative ACK that advances; it does not do so in fast recovery/RTO recovery or when data has already been SACKed, because other recovery mechanisms handle those cases.

When PTO expires, the sender sends a probe only if no earlier probe remains outstanding and it has taken a new RTT sample since the prior probe (or since connection start). If unsent data exists and the receive window allows it, the sender transmits that new segment. Otherwise it retransmits the highest-sequence segment sent so far. Retransmission handles an ambiguity: an ACK/SACK for the final segment shows that the receiver got the tail byte, whether from the original or probe copy; earlier ranges that remain unacknowledged may be losses. One outstanding probe may temporarily put one segment beyond `cwnd`; the excess is tracked as in-flight and credited back when an ACK arrives.

If the probe reaches the receiver, its ACK may let RACK mark ranges before the probe as lost and start fast recovery. If the probe is also lost or does not restore progress, RTO remains the fallback. When the probe is a retransmission and the eventual ACK advances past that range, the sender must also have congestion control respond to the loss repaired by the probe. A matching DSACK or a duplicate ACK with no SACK can instead indicate that both copies arrived, so the probe was merely a duplicate and there is no new loss to react to.

### Timers, congestion control, and limits

RACK, TLP, and RTO represent different events: the **reordering timer** rechecks a range after later delivery provided evidence; **PTO** actively sends a probe to request an ACK; **RTO** is the conservative last resort. RFC 8985 makes the reordering timer, TLP PTO, RTO, and zero-window-probe timer mutually exclusive across their respective scenarios; when arming a RACK or TLP timer, the sender should cancel other pending timers. After attempting a TLP, if data remains in flight, the sender uses RTO as the fallback rather than firing repeated PTOs in succession.

RACK marks a range lost but does not choose the sending rate or grant permission to retransmit. The sender retransmits only when congestion control permits; the RFC recommends PRR for the recovery response. RFC 6675 must not be combined unchanged with RACK-TLP: its `NextSeg` does not fully handle lost retransmissions or the corresponding congestion response. These are the RFC algorithm and requirements, not a claim that every operating system enables one identical configuration.

Reordering beyond `reo_wnd` can still cause a spurious retransmission; a timer can expire too early, especially without DSACK. In return, RACK uses elapsed time rather than a fixed segment count, so it works with small application-limited flights, tail loss, and lost retransmissions. TLP reduces the chance of waiting for RTO when feedback is sparse, but cannot guarantee that a probe arrives or its ACK returns. RTO remains necessary when feedback and probes fail to restore progress. A late packet can still resemble a loss, so loss detection is an inference rather than direct observation.

## Spurious timeouts, reordering, and duplicate packets

An RTO is not direct evidence of packet loss. If the original copy was only delayed, retransmitting may send a duplicate and reduce the congestion window unnecessarily. Three common forms of evidence differ in timing; the [RTT/RTO note](/en/notes/network/tcp-rtt-estimation-rto/) explains the detectors and response in more detail.

| Mechanism | When evidence arrives | Signal | Main limitation |
| --- | --- | --- | --- |
| DSACK | After the receiver gets duplicate data and the DSACK returns | A byte range is reported as received more than once | Late; SACK must have been negotiated and the ACK must reach the sender |
| Eifel | With the first acceptable ACK after retransmission | TSecr older than the saved retransmission TSval suggests the original copy caused the ACK | Requires TCP Timestamps; detection must be separated from the congestion-state response |
| F-RTO | In the first ACKs after an RTO | The sender probes with new data; continued ACK progress suggests a spurious timeout | No TCP option required, but it handles RTO-triggered retransmissions, not spurious fast retransmit |

Reordering can happen in both the data and ACK directions. IP does not promise packet order. On the data path, suppose the receiver is waiting for the first byte of B but C arrives first. It buffers C and keeps the cumulative ACK at B; later segments beyond the gap can generate more duplicate ACKs. If B arrives before the sender's loss detector concludes it was lost, the ACK can advance over the buffered bytes and B need not be retransmitted. A detector that uses duplicate ACKs may retransmit B if enough later data passes it, even when the original was only reordered. RACK combines transmission timing with SACK to infer loss over time; both approaches balance quick recovery against waiting long enough for reordered packets.

On the ACK path, an ACK that advances farther can reach the sender before an older ACK. The sender does not move `SND.UNA` backward because of that old ACK, but several ACKs arriving together followed by a sudden large advance can make sending bursty and reduce how well the sender uses available bandwidth. A capture in both directions can therefore show an order different from the order in which packets were sent.

Packet duplication can create similar evidence: if a packet is copied several times, each copy reaching the receiver may generate a duplicate ACK. A sender without SACK can mistake those ACKs for evidence that later packets arrived beyond a missing packet and trigger an unnecessary fast retransmit. SACK describes out-of-order data; DSACK can report the duplicated range. The sender may still have retransmitted before the DSACK returns.

## Destination metrics

Some TCP implementations retain destination metrics and use suitable information to initialize a new connection. On Linux, inspect them with `ip tcp_metrics show 192.0.2.20` (or place `address` before the address). Depending on the kernel, an entry can show `rtt`, `rttvar`, `cwnd`, `ssthresh`, or `reordering`; the command and fields are documented in [ip-tcp_metrics(8)](https://man7.org/linux/man-pages/man8/ip-tcp_metrics.8.html). This is Linux-specific state, not a TCP wire field or protocol guarantee. The cache is bounded, and metrics can change before a later connection uses them.

## Repacketization: byte ranges stay, segments may change

TCP acknowledges byte sequence, not “packet number 4.” A retransmission therefore does not have to reproduce the original segment boundaries. The book's trace uses relative sequence numbers and text payload; follow the byte ranges rather than memorizing packet numbers:

| Step | Bytes / segment | ACK and receiver state |
| --- | --- | --- |
| First line arrives | `[1,14)`, 13 bytes `hello there\r\n` | `ACK=14`; the prefix is contiguous through byte 13 |
| The intervening range has not reached the receiver | `[14,29)`, 15 bytes `line number 2\r\n` have not arrived | The receiver still needs byte 14 |
| New data arrives beyond the gap | `[29,36)`, 7 bytes `and 3\r\n` | `ACK=14`, SACK reports `[29,36)`; the receiver holds these 7 bytes but cannot deliver across the gap |
| The sender repairs the gap and ends the stream | A larger segment carries `[14,36)`, 22 bytes, with FIN | The segment repeats the 7 SACKed bytes alongside the 15 missing bytes; FIN consumes the next sequence number, so the final ACK can be 37 |

The retransmitted segment `[14,36)` covers both the missing `[14,29)` range and the already SACKed `[29,36)` range. This does not violate SACK: the receiver removes duplicate bytes by sequence space and fills the gap. FIN follows the 22 data bytes and consumes one more sequence number. The new payload must not exceed the peer's advertised MSS, and the complete IP packet must fit the PMTU. The trace shows that byte sequence is the basis for recovery; segment boundaries are just how the sender packages bytes for one transmission.

There is a one-byte count discrepancy in the book's description: it calls `line number 2` 14 bytes, while the capture's sequence range `[14,29)` is 15 bytes. The example above follows the range supported by the capture and the retransmission arithmetic `[14,36)`; it does not guess which line-ending convention accounts for the extra byte.

## Attacks on retransmission

A low-rate Shrew denial-of-service attack sends short bursts on a cycle close to the sender's retransmission schedule. If each burst causes loss just as the sender retries, TCP treats it as congestion, reduces its rate, and exponentially backs off the RTO; throughput can approach zero even when the attack's average rate is low. Randomizing RTO timing has been proposed to make retry times harder to predict, but it is not a standalone guarantee against denial of service.

Other actions can distort the estimator. An attacker that delays segments or ACKs can create a large RTT sample, making the sender wait longer when a packet is lost. Conversely, a forged ACK that the sender accepts can create an artificially small RTT sample and make retransmissions too aggressive. This depends on the ability to produce an ACK valid for the connection state; an arbitrary ACK on the network is not automatically accepted.

[RFC 5961](https://www.rfc-editor.org/rfc/rfc5961.html) reduces some blind in-window injection using state checks and challenge ACKs in specified cases. It does not address every form of congestion, RTT manipulation, or deliberate packet loss. The TCP checksum is not peer authentication. When a capture shows unexpected ACKs or repeated retries, consider sequence/window validation, the observation point, SACK/DSACK, and congestion-control policy; the label “retransmission” alone does not identify the cause.

SACK-based recovery adds another check against some blind attacks that forge duplicate ACKs to make the sender reduce `cwnd`: a forged segment outside the receive window may cause a repeated cumulative ACK, but it cannot make the receiver report a SACK block for new in-window data the receiver has not seen. Requiring SACK evidence can therefore block this kind of false trigger. This is not ACK authentication and does not stop every attack; RFC 6675 describes it as an additional protection, not a security guarantee.

RACK adds one specific resistance: RFC 8985 says ACK splitting does not fool this detector. An ACK sender can acknowledge each byte of one segment in separate small ACKs, but those bytes share the same `xmit_ts`; the ACKs alone do not create evidence that a later-sent segment arrived, which RACK needs to infer that an earlier range was lost. The RFC still retains the SACK-related security considerations from RFC 6675. This protects against one ACK-splitting pattern; it does not authenticate all ACK/SACK feedback or protect TCP from every nonconforming receiver.

SACK does not turn TCP into a message protocol; it improves recovery for a byte stream. Sender and receiver still need buffers and state.

## Packet captures and interpretation

A capture containing duplicate ACKs or retransmissions is not enough to identify where a packet was lost. Captures at the sender, receiver, a switch mirror, and a NIC with offload enabled can each show a different view. Correlate timestamps, sequence space, ACKs, retransmissions, interfaces, and counters.

## Summary

- RTO uses RTT and its variation, and backs off after a timeout.
- Duplicate ACKs can indicate a byte gap; fast retransmit avoids waiting for the RTO.
- SACK identifies received blocks so the sender can recover more selectively.
- Reordering can look like loss and cause unnecessary retransmissions.
- Packet captures must be interpreted in light of observation point and offload.

## Change one event

**1. B has been retransmitted and ACK 4001 returns while D remains missing. Can the sender release C `[3001,4001)`? What about E `[5001,6001)`?**

C can be released because cumulative ACK 4001 covers every byte through 4000. E is only SACKed and must be retained. The ACK boundary is the next byte needed, not the last byte received.

**2. The original B arrives just before its retransmission. Were the earlier SACK reports wrong?**

No. SACK reports ranges present when the receiver generated the ACK; a gap does not prove the packet was destroyed in transit. The original B advances the ACK past C, and the retransmission may become a duplicate. DSACK can report that duplicate when supported, but does not identify where reordering happened.

**3. Only H `[8001,9001)` is lost and the application sends nothing more. Can earlier packets generate three duplicate ACKs for H?**

In the trace above, packets before H do not pass its hole and therefore cannot trigger ACKs for data beyond it. The sender may wait for RTO. When implemented, TLP can send a probe to obtain earlier feedback; do not assume every tail loss must wait for RTO or that every stack uses TLP.

**4. The sender has exactly one `SMSS` left in `cwnd - Pipe`; B and D both meet the loss test, and B has the lower sequence number. What does `NextSeg` choose, and can D be sent immediately after B?**

`NextSeg` chooses B, the lowest-sequence hole already marked lost. Sending B consumes the one-`SMSS` budget; D can follow immediately only if enough `cwnd - Pipe` and receiver-window space remains after the update. Otherwise, the sender waits for more feedback.

**5. A receiver ACKs each byte in one `SMSS` segment separately. Do those small ACKs make RACK think that a later-sent segment arrived?**

No. Bytes from the same transmission have the same `xmit_ts`, so splitting the ACKs does not advance the newer-transmission timestamp RACK uses to infer loss. This blocks that specific ACK-splitting pattern; it does not make SACK authenticated data.

## Read next

TCP windows control how much data is in flight and how quickly a receiver can consume it.
