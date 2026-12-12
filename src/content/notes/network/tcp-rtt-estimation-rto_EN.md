---
title: "RTT estimation and retransmission timeout calculation"
category: "Network"
tags: ["network", "tcp", "rto", "rtt"]
description: "Understand smoothed RTT, variation, timer backoff, and why one fixed timeout cannot fit every path."
sources:
  - title: "Computing TCP's Retransmission Timer (RFC 6298)"
    url: "https://www.rfc-editor.org/rfc/rfc6298.html"
  - title: "TCP Extensions for High Performance (RFC 7323)"
    url: "https://www.rfc-editor.org/rfc/rfc7323.html"
  - title: "TCP Congestion Control (RFC 5681)"
    url: "https://www.rfc-editor.org/rfc/rfc5681.html"
  - title: "TCP DSACKs (RFC 3708)"
    url: "https://www.rfc-editor.org/rfc/rfc3708.html"
  - title: "The Eifel Detection Algorithm (RFC 3522)"
    url: "https://www.rfc-editor.org/rfc/rfc3522.html"
  - title: "Forward RTO-Recovery (F-RTO) (RFC 5682)"
    url: "https://www.rfc-editor.org/rfc/rfc5682.html"
  - title: "The Eifel Response Algorithm for TCP (RFC 4015)"
    url: "https://www.rfc-editor.org/rfc/rfc4015.html"
  - title: "Linux TCP RTT estimator (tcp_input.c)"
    url: "https://github.com/torvalds/linux/blob/master/net/ipv4/tcp_input.c"
  - title: "Linux TCP RTO calculation (include/net/tcp.h)"
    url: "https://github.com/torvalds/linux/blob/master/include/net/tcp.h"
updated: 2026-10-28
translationKey: "network/tcp-rtt-estimation-rto"
---

RTT changes with congestion, routes, queues, and endpoint load. If a timeout is too short, a sender retransmits data that already arrived (a spurious retransmission); if it is too long, recovery from loss is slow. TCP uses an estimator instead of a fixed timeout.

This note follows §§14.1–14.4 and the spurious-timeout detection mechanisms in §14.7 of *TCP/IP Illustrated, Volume 1, second edition* (printed pages 647–667 and 677–682), with timer and timestamp behavior cross-checked against the RFCs below. It assumes that TCP numbers bytes and that an ACK identifies the next missing byte; review [sequence numbers and options](/en/notes/network/tcp-sequence-numbers-and-options/) first if needed.

## Smoothed RTT and variation

The estimator in [RFC 6298](https://www.rfc-editor.org/rfc/rfc6298.html) uses `SRTT` for smoothed RTT and `RTTVAR` to track variation. It computes RTO as `SRTT + max(G, 4 × RTTVAR)`, where `G` is timer granularity. The safety margin grows with RTT variation, then RTO is subject to suitable bounds.

With the first RTT sample `R`, TCP sets `SRTT = R` and `RTTVAR = R/2`; later samples update both EWMAs with different weights. The RFC recommends rounding an RTO below one second up to one second. Implementations may also apply bounds appropriate to their timers and policies.

RTT is usually estimated separately for each connection. TCP tracks a timer for unacknowledged data that consumes sequence space, including SYN and FIN; a pure ACK consumes no sequence space. Timestamp echo can provide samples more often and help distinguish retransmissions, but TCP clocks need only advance suitably; the two machines do not need synchronized clocks.

New samples can be noisy. EWMA smooths them but responds slowly to abrupt changes. Timer granularity and scheduling also introduce error.

## Work through an update without losing the old state

To work through RFC 6298, use milliseconds throughout, `G = 1 ms`, and no intermediate rounding. The first samples, `100 ms` and `140 ms`, both come from data that has not been retransmitted. `RTTVAR` is a smoothed estimate of absolute deviation; it is not a variance measured in ms².

| RTT sample | SRTT before update | New RTTVAR | New SRTT | Formula RTO | RTO with the 1 s lower bound |
| --- | --- | --- | --- | --- | --- |
| First: 100 ms | None | 100/2 = 50 | 100 | 100 + 4×50 = 300 | 1000 ms |
| Next: 140 ms | 100 | ¾×50 + ¼×\|100−140\| = 47.5 | ⅞×100 + ⅛×140 = 105 | 105 + 4×47.5 = 295 | 1000 ms |

The second deviation uses the **old SRTT of 100**, before SRTT becomes 105. Updating SRTT first and using 105 in the deviation changes the algorithm. The formula RTO falls from 300 to 295 ms even though the new RTT is higher: the new sample remains fairly close to SRTT compared with the deliberately large initial RTTVAR. A rising RTT does not imply that every individual RTO update must rise. The lower bound makes both actual timeout intervals in this example one second.

Now change the path abruptly to an RTT of 900 ms, retaining the state just calculated. `RTTVAR = ¾×47.5 + ¼×|105−900| = 234.375 ms`, `SRTT = 204.375 ms`, and the new RTO is `1141.875 ms`. Variation reacts more strongly than SRTT because its new-sample weight is ¼ rather than ⅛. The estimator must also retain enough history to avoid forgetting a long queue after just a few short samples.

These results follow from the RFC and the stated assumptions; they are not measurements from a particular kernel. [RFC 6298 §2](https://www.rfc-editor.org/rfc/rfc6298.html#section-2) specifies estimator update order and requirement levels. Measured values can differ with timer granularity, configured bounds, and implementation details.

## Linux keeps a variation envelope across a data flight

The RFC formula above is the standards model. Current Linux source keeps additional state to respond to frequent RTT samples and retain the variation peak over a flight of data. This is implementation behavior, not a new RFC formula.

Linux stores `srtt_us` scaled by 8, so `srtt_us >> 3` is the SRTT used in the RTO calculation. `mdev_us` and `mdev_max_us` use a scale of 4: define `D = mdev_us / 4` to read the current deviation in time units. `rttvar_us` is also four times the RTTVAR contribution; Linux therefore adds it directly to SRTT when calculating RTO, then converts to timer ticks and applies configured bounds.

For a valid sample `R`, let `e = R − old_SRTT`. Linux updates `new_SRTT = old_SRTT + e/8`. The deviation `D` usually moves one quarter toward `|e|`: `new_D = D + (|e|−D)/4`. There is a special branch when RTT decreases (`e < 0`) and the new deviation is above `D`: Linux divides that positive correction by 8 again, yielding `new_D = D + (|e|−D)/32`. This makes the deviation increase more slowly in that case; the kernel's integer shifts can truncate fractional parts.

Linux also keeps `mdev_max_us`, the largest deviation observed in the current sequence flight. If it rises, `rttvar_us` rises immediately so the RTO does not forget a recent spike. When the cumulative ACK passes the `rtt_seq` marker, the kernel closes the flight: if the new peak is below `rttvar_us`, it moves `rttvar_us` one quarter toward that peak; it then sets a new sequence marker and initializes the next flight's peak from `tcp_rto_min_us`. This is a boundary based on sequence progress, not a separate wall-clock timer.

### One sample shows why Linux differs from the RFC table

Assume the first sample is `100 ms`, `tcp_rto_min_us ≤ 200 ms`, no other bound applies, and integer rounding is ignored.

| Sample | Old SRTT | Error `e` | New SRTT | New `D` | `mdev_max` / `rttvar` in the flight |
| --- | ---: | ---: | ---: | ---: | ---: |
| First sample: 100 ms | — | — | 100 ms | 50 ms | 200 ms / 200 ms |
| 140 ms | 100 ms | +40 ms | 105 ms | `50 + (40−50)/4 = 47.5 ms` | Peak remains 200 ms; `rttvar` remains 200 ms |

The second sample lowers the current deviation to `47.5 ms`, but Linux does not lower `rttvar` immediately because the `200 ms` peak is still part of the unclosed flight. Before conversion to ticks and bounds, the RTO is `105 + 200 = 305 ms`. The per-sample RFC table gives `105 + 4×47.5 = 295 ms`. The results differ because Linux retains a peak over a flight; do not substitute one table for the other when describing a specific implementation.

Kernel source can change between releases; see the [estimator in `tcp_input.c`](https://github.com/torvalds/linux/blob/master/net/ipv4/tcp_input.c) and the [RTO helper in `include/net/tcp.h`](https://github.com/torvalds/linux/blob/master/include/net/tcp.h). This is a hand-derived trace, not a result measured on a running kernel.

## Ambiguous ACKs and Karn's algorithm

If a sender retransmits a segment, an incoming ACK might acknowledge the original or the retransmission. The sender cannot know which RTT sample is valid. Karn's algorithm skips ambiguous RTT samples unless timestamps distinguish them. Repeated timeouts usually trigger exponential backoff to reduce load on a failing path.

Karn's algorithm handles RTT ambiguity by skipping samples for retransmitted data when an ACK cannot be associated with one transmission. After each RTO, [RFC 6298](https://www.rfc-editor.org/rfc/rfc6298.html) requires doubling the RTO; when a valid sample from non-retransmitted data arrives, TCP updates the estimator and computes an RTO from `SRTT` and `RTTVAR`. A timeout also signals congestion control to reduce its sending rate while the path makes no progress.

A TCP connection commonly has one active retransmission timer for unacknowledged data; when ACK advances, the timer is canceled or updated for remaining data. This is the final recovery timer when there are not enough ACKs for fast retransmit. It is designed not to fire during normal conditions.

## What progress does the timer track?

Distinguish the **RTO interval** from the **timer's expiry time**. Under the management procedure recommended in [RFC 6298 §5](https://www.rfc-editor.org/rfc/rfc6298.html#section-5), sending data starts the timer if it is stopped; an ACK for new data restarts it when outstanding data remains. Acknowledging everything stops it. Sending additional data while it is running does not itself postpone expiry; a duplicate ACK acknowledging no new bytes does not itself postpone it under this procedure. On expiry, retransmit the earliest unacknowledged segment, double RTO, and restart the timer.

### A handshake timeout changes the data-phase RTO

Before an RTT sample exists, the RFC recommends an initial RTO of one second. One second can still be shorter than the RTT of some paths. [RFC 6298 §5.7](https://www.rfc-editor.org/rfc/rfc6298.html#section-5.7) therefore defines a phase transition: if the timer expires while the sender is awaiting an ACK for a SYN and the implementation is using an RTO below three seconds, then, when the three-way handshake completes and data transmission begins, the RTO must be reset to three seconds.

For example, the sender sends a SYN with a one-second RTO. No ACK arrives, so the timer expires and the sender retransmits the SYN; backoff makes RTO two seconds. If the handshake completes before the next timeout, RTO is set to three seconds as the data phase begins. This rule does **not** make the sender wait three seconds before retransmitting the SYN: the first retry still follows the active timer. If backoff has already raised RTO to at least three seconds, the rule does not reduce it to three. Separating the phases preserves a quick initial connection attempt while making the data timeout more conservative after a delayed handshake.

Assume an established connection, `RTO = 1 s`, no timestamps, and no fast recovery or other probes. The sender sends three 1000-byte segments. `[a,b)` includes bytes a through b−1. All times below are measured at the sender.

| Time | Event | State afterward |
| --- | --- | --- |
| 0.00 s | Send A `[1001,2001)` | Start timer; expiry 1.00 s |
| 0.20 s | Send B `[2001,3001)` | Timer already running; expiry remains 1.00 s |
| 0.40 s | Send C `[3001,4001)` | Expiry remains 1.00 s |
| 0.60 s | Receive ACK 2001 for A | B/C remain; restart to expire at 1.60 s, assuming RTO remains 1 s after updating |
| 0.80 s | Receive duplicate ACK 2001 because C arrived before B | No new bytes acknowledged; expiry remains 1.60 s |
| 1.60 s | Timer expires | Retransmit B; RTO becomes 2 s; next expiry 3.60 s |
| 1.75 s | Receive ACK 4001 | B filled the hole and C was already buffered; everything is acknowledged, so stop timer |

At 1.75 s, `1.75−1.60 = 0.15 s` is not a valid RTT sample for B: the ACK could have been generated by the original B arriving late. Nor can we use `1.75−0.20 = 1.55 s` without knowing which transmission caused the ACK. Karn's rule excludes this sample when the ambiguity cannot be resolved. Receipt of this ACK does not immediately restore the backed-off RTO to 1 s; a new valid sample can permit recomputing it. If B remains unacknowledged, subsequent waits are 2 s and then 4 s, subject to stack bounds and connection-abandonment policy.

This timeline also shows why RTO is not an application deadline. Partial progress can restart the timer, and a connection may retry repeatedly. A request that must finish within two seconds still needs an application deadline and a policy for an unknown outcome; reducing RTO does not provide that guarantee.

## Timestamps and RTT with reordering

TCP Timestamps carry the sender's TSval and the peer echoes it as TSecr. The sender subtracts TSecr from its local clock to obtain an RTT sample; the two hosts do not need synchronized clocks. The same option also supports PAWS, but PAWS uses timestamp ordering to check for old segments rather than to measure delay. The option negotiation, wrap rules, and `TS.Recent` state are covered in the [TCP options note](/en/notes/network/tcp-options-mss-window-scaling/).

When segments arrive out of order, a receiver commonly ACKs immediately to report the gap. Timestamp echo is generally associated with the most recent segment that advanced the cumulative ACK, not simply the newest segment to arrive. Therefore, RTT samples during reordering or loss can be larger and make TCP less aggressive about retransmission; this trade-off helps reduce spurious retransmissions.

### Delayed ACKs include the wait for acknowledgment in RTT

Assume the sender's timestamp clock counts milliseconds. A `[1001,2001)` carries `TSval=100`, B `[2001,3001)` carries `TSval=110`, and they arrive in order. The receiver delays A's ACK, then sends `ACK=3001, TSecr=100` when B arrives. If this ACK returns when the sender's clock reads 160, the RTT sample is `160−100 = 60 ms`, not the 50 ms measured from B. Echoing A's timestamp retains the delayed-ACK wait: that is part of how long the sender actually waits for progress.

If B arrives before A while the receiver expects byte 1001, B does not replace the echoed timestamp with a newer value merely because it just arrived. The gap ACK retains the earlier state; when A fills the hole, ACK 3001 echoes A’s timestamp. Timestamps support RTTM without making every echo a valid sample: [RFC 7323 §4](https://www.rfc-editor.org/rfc/rfc7323.html#section-4) permits TSecr to update RTT only when the received segment advances `SND.UNA`, acknowledging new data. A window update that acknowledges no additional bytes is therefore not an RTT sample.

### An echoed timestamp is not automatically a valid RTT sample

An arriving segment can carry `TSecr` even if it does not acknowledge additional data sent by this endpoint. In a one-way flow, if the sender is idle because its application has no data, a segment from the peer could make the clock difference include that idle period as if it were RTT. The rule to update the estimator only when `SND.UNA` advances prevents this invalid sample. When eligible, the sender subtracts TSecr from its own clock; it does not need to know the peer's clock time.

Timestamps can produce multiple RTT samples in one RTT. However, the `alpha` and `beta` weights in the RFC 6298 estimator were chosen assuming at most one sample per RTT. [RFC 7323 §4.2](https://www.rfc-editor.org/rfc/rfc7323.html#section-4.2) therefore advises implementations to preserve the spirit of RFC 6298's sampling history; sampling every packet does not automatically improve the RTO and can make the estimator forget path history too quickly. RTTM is a way to observe RTT; RFC 6298 still governs how SRTT/RTTVAR are updated, how RTO is calculated, and how backoff works.

## When RTO fires too early: detection and response

An expired RTO tells the sender only that it did not receive a progressing ACK before the deadline. It does not prove that a packet was lost: an ACK may be delayed or lost, a queue may suddenly grow, or the original packet may be reordered. The sender retransmits to avoid waiting indefinitely, but it may send duplicate data and apply a congestion response as if loss had occurred.

The three detection methods below rely on different evidence:

| Mechanism | Evidence | What it can detect | Trade-off |
| --- | --- | --- | --- |
| Duplicate SACK (DSACK) | The receiver reports a byte range it received more than once in a SACK block | The sender learns that a copy of that range reached the receiver and can identify an unnecessary retransmission after the DSACK returns | Detection is usually late; both endpoints must support SACK/DSACK, and the ACK carrying DSACK must reach the sender |
| Eifel detection | After retransmission, the sender compares the timestamp echoed in the first acceptable ACK with the saved TSval of the retransmission | An older TSecr shows that the original transmission generated the ACK; an RTO or fast retransmit may have been unnecessary | Requires negotiated TCP Timestamps; detection does not itself restore congestion state |
| F-RTO | After an RTO, the sender observes progressing ACKs and tries to send previously unsent data | If the second ACK acknowledges data not retransmitted because of the RTO, the timeout may have been spurious; duplicate ACKs are not enough evidence for that conclusion | Needs no TCP option, but handles RTO-triggered timeouts only; new data and window space must be available |

DSACK is useful when both the original and retransmitted copies arrive: the receiver notices the duplicate and reports the range. The sender learns this only after the ACK round trip, so it may already have sent more data or reduced its congestion window. Eifel can report earlier: RFC 3522 compares the saved timestamp of the retransmission with TSecr in the first acceptable ACK for that data. An ACK echoing an older timestamp indicates that the original copy generated it. Losing one ACK does not necessarily erase the evidence, because a later progressing ACK may still echo the old timestamp. If many ACKs are lost, DSACK and Eifel can help distinguish a case that either method alone may misclassify.

F-RTO is a sender-side probe that needs no TCP option. After retransmitting the first unacknowledged bytes because of an RTO, the sender sends new, previously unsent data only if the first ACK advances the window and space is available. It then inspects the next ACK: if that ACK advances to data that was not retransmitted because of the timeout, the sender has evidence that the timeout was spurious; if either ACK is a duplicate, there is not enough evidence and ordinary recovery continues. This is an explanatory model of the algorithm; the SACK-enhanced version, window-limited cases, and recovery states have their own rules in [RFC 5682](https://www.rfc-editor.org/rfc/rfc5682.html#section-3). F-RTO does not detect a spurious fast retransmit.

**Detection** is not the same as **response**. RFC 4015 separates Eifel Response from its detector, so a suitable detection algorithm can provide the result. When a timeout starts, the algorithm saves `SRTT_prev = SRTT + 2G` and `RTTVAR_prev = RTTVAR`. After detecting a spurious timeout, it can avoid unnecessary go-back-N behavior when detection is early and restore congestion state conservatively to avoid a burst; if the ACK also signals congestion through ECN, it does not reverse the congestion response. For the first sample `m` from data that was unsent when the timeout occurred, the estimator is adjusted as `SRTT = max(SRTT_prev, m)` and `RTTVAR = max(RTTVAR_prev, m/2)`, then RTO is recomputed and bounded. Retaining the larger values avoids immediately shrinking the timeout after a delay spike. The standardized response applies to timeout-triggered retransmissions; RFC 4015 does not define the corresponding response for a spurious fast retransmit. Both detection and response depend on TCP-stack support; no connection is guaranteed to use them.

## Fast recovery differs from RTO

Duplicate ACKs or SACK can indicate loss while packets are still arriving, enabling fast retransmit. RTO fires after ACK feedback has been absent long enough and usually reduces the sending rate more sharply. Reordering or delayed ACKs can affect the trigger.

## Summary

- RTO uses smoothed RTT and variation, with bounds.
- A retransmitted segment makes RTT samples ambiguous.
- Karn's algorithm avoids invalid samples; repeated timeouts back off to reduce load.
- Fast retransmit relies on ACK feedback; RTO is a timer fallback.
- RTT and latency vary with queues, routes, and endpoints.
- Linux uses fixed-point estimator state, keeps a deviation peak across a sequence flight, and has a branch-specific gain; do not equate those implementation details with the RFC table.

## Change one condition

**1. No more ACKs after 0.80 s.** In the timeline, does the next retransmission of B occur at 3.60 or 2.60 s? Explain using the timer state.

**2. A queue has just drained.** The sender has SRTT 300 ms and RTTVAR 20 ms, then takes a valid 100 ms sample. Ignore the lower bound to expose the formula: does RTO rise or fall?

**3. A capture shows only ACK 4001.** Can you conclude that B was lost and a retransmission repaired it?

**4. Old SRTT is 100 ms, `D = mdev_us/4` is 20 ms, and the next valid sample is 40 ms. Ignoring integer rounding, calculate SRTT and `D` for Linux's special branch. Why does the result differ from an ordinary deviation EWMA?**

**Explanation:**

1. 3.60 s. At 1.60 s the sender retransmitted and increased the RTO interval from 1 to 2 s; the next expiry is `1.60+2`. It is not calculated from B's original transmission time. An ACK covering everything before that deadline would stop the timer.
2. `RTTVAR = ¾×20 + ¼×|300−100| = 65 ms`, `SRTT = ⅞×300 + ⅛×100 = 275 ms`; RTO rises from `300+4×20 = 380` to `275+4×65 = 535 ms`. RTT falls, but the larger deviation widens the safety margin. With a one-second lower bound, both RTO values become one second. This is a consequence of including variation in the estimator; average RTT alone cannot determine a suitable timeout for every path.
3. No. The original B may merely have arrived late, or an earlier ACK may have been lost. You need further evidence from both endpoints and timestamps/DSACK when available. The ACK establishes acknowledgment of that byte prefix at TCP, not application processing of the request. Without negotiated timestamps, Eifel is unavailable; F-RTO can still detect some spurious RTOs because it needs no TCP option.
4. `e = 40−100 = −60 ms`; new SRTT is `100−60/8 = 92.5 ms`. `|e|−D = 60−20 = 40 ms` is positive, so Linux divides that correction by 8 again: `new_D = 20+40/32 = 21.25 ms`. An ordinary EWMA gives `20+40/4 = 30 ms`. Linux limits the deviation's growth in the falling-RTT branch so one unexpectedly low sample does not inflate RTO as quickly.

## Read next

SACK and duplicate SACK help handle reordering, loss, and unnecessary retransmission.
