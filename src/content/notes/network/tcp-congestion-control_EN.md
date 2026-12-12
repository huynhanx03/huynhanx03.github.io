---
title: "TCP congestion control: slow start, loss, and fairness"
category: "Network"
tags: ["network", "tcp", "congestion control", "cubic"]
description: "Follow the congestion window, slow start, and recovery to understand how TCP shares bandwidth among flows."
updated: 2026-10-29
sources:
  - title: "TCP Congestion Control (RFC 5681)"
    url: "https://www.rfc-editor.org/rfc/rfc5681.html"
  - title: "Congestion Window Validation (RFC 2861, now Historic)"
    url: "https://www.rfc-editor.org/rfc/rfc2861.html"
  - title: "Updating TCP to Support Rate-Limited Traffic (RFC 7661, Experimental)"
    url: "https://www.rfc-editor.org/rfc/rfc7661.html"
  - title: "CUBIC for Fast and Long-Distance Networks (RFC 9438)"
    url: "https://www.rfc-editor.org/rfc/rfc9438.html"
  - title: "The Addition of Explicit Congestion Notification (ECN) to IP (RFC 3168)"
    url: "https://www.rfc-editor.org/rfc/rfc3168.html"
  - title: "More Accurate Explicit Congestion Notification Feedback in TCP (RFC 9768)"
    url: "https://www.rfc-editor.org/rfc/rfc9768.html"
  - title: "IETF Recommendations Regarding Active Queue Management (RFC 7567)"
    url: "https://www.rfc-editor.org/rfc/rfc7567.html"
  - title: "FQ-CoDel Linux traffic-control manual"
    url: "https://www.man7.org/linux/man-pages/man8/tc-fq_codel.8.html"
  - title: "Linux IP sysctl documentation"
    url: "https://docs.kernel.org/networking/ip-sysctl.html"
translationKey: "network/tcp-congestion-control"
---

If every sender transmits as fast as possible, router queues fill, latency rises, and packets are dropped. TCP congestion control adjusts in-flight data in response to network signals to share resources and reduce congestion collapse.

## Congestion window

`cwnd` limits unacknowledged data the sender injects into the network according to its congestion estimate; `rwnd` is the amount the receiver is still willing to accept. In the basic window model, the limit on data in flight is `W = min(cwnd, rwnd)`. To find how much new data the sender can inject now, calculate `max(0, W − FlightSize)`, then account for application data, pacing, and other limits. `cwnd` is sender-side state; it is not advertised like `rwnd`.

For example, let `SMSS=1,400` bytes, `cwnd=10 SMSS`, `rwnd=8 SMSS`, and `FlightSize=7 SMSS`. The smaller window is 8 SMSS, but only `8−7=1 SMSS` can be sent now. The receiver has room for 8 SMSS; the network estimate allows at most 10 SMSS unacknowledged. `rwnd` asks, “Does the receiver have room?” `cwnd` asks, “How much unacknowledged data may the sender keep in the network?” Each direction of a bidirectional connection has its own state.

ACKs clock the sender: when acknowledged data leaves flight, the sender can put new data into the network, provided both limits allow it. On a stable path, an amount near the bandwidth-delay product (BDP) keeps the path full. Much less may leave the link idle; much more may build a queue and increase delay. Throughput alone therefore cannot tell whether a path is healthy or has an excessively long queue.

Estimate the data needed in flight with `BDP = bottleneck bandwidth × RTT`. With a 100-Mbit/s bottleneck and 40-ms RTT, BDP is `100,000,000 × 0.040 ÷ 8 = 500,000` bytes, or about 357 segments of 1,400 bytes. If `cwnd` is only 20 segments, then even with data always available and room at the receiver, the window limits throughput to about `20 × 1,400 ÷ 0.040 = 700,000` bytes/s, or 5.6 Mbit/s. This is an estimate for a relatively stable one-way path; the application, CPU, receiver, and other constraints can still make throughput lower.

## Slow start and congestion avoidance

A connection begins with an initial congestion window, then grows as ACKs confirm data. Slow start probes the path quickly; congestion avoidance continues probing more cautiously. `cwnd` and `ssthresh` are sender state, while their exact updates depend on the active controller.

Slow start does not mean the sender initially transmits slowly: `cwnd` grows quickly with ACKs, roughly doubling each RTT when ACKs acknowledge every segment. It probes capacity; it does not certify that the network is uncongested. When the window reaches a threshold or the sender sees a congestion signal, the controller switches to more cautious growth or reduces the rate. `ssthresh` marks a control boundary; it is not a fixed speed limit.

Loss does not prove a router is overloaded: link errors or reordering can also make packets disappear or arrive late. Conversely, queues can increase RTT before dropping packets. A controller has to infer path conditions from ACKs, delivery rate, RTT, loss, and ECN; it cannot directly see a router's queue.

Do not combine loss detection with congestion control. RACK-TLP can identify a likely lost packet from send times and ACK/SACK feedback; the active controller decides how to change its window or sending pace. RTO handles cases where ACKs no longer show progress. See [modern TCP congestion control](/en/notes/network/tcp-congestion-control-algorithms/) for CUBIC, BBRv3, and ECN, and [TCP loss recovery](/en/notes/network/tcp-retransmission-rto-sack/) for retransmission details.

## After a long pause, is the old `cwnd` still trustworthy?

`cwnd` is an estimate of capacity TCP has used, not bandwidth reserved for a connection. If a sender stops transmitting long enough, the ACK clock also stops; meanwhile, the route or competing traffic can change. Sending the entire old window immediately may create a burst the current path cannot handle.

RFC 5681 gives the baseline idle-restart rule: if the sender has not sent data for more than one RTO, before transmitting again it **SHOULD** reduce `cwnd` to no more than the restart window `RW = min(IW, cwnd)`, then use slow start to rebuild the ACK clock. Measure the pause from the sender's **last data transmission**. With HTTP keep-alive, a server may receive a new request after being quiet; that incoming packet does not show that the server recently used the outbound path.

The book describes the earlier **Congestion Window Validation** method in RFC 2861, which was Experimental at the time. It distinguishes a truly idle sender from one with data that is application-limited. Both branches preserve `ssthresh` as a memory of the earlier window: `ssthresh = max(ssthresh, 3/4 × cwnd)`. During idle time, `cwnd` is halved for each unused RTT, but never below 1 SMSS. During an application-limited period, the sender records `W_used`, the window actually used, then sets `cwnd = (cwnd + W_used)/2`.

For `cwnd=16 SMSS`, `ssthresh=8 SMSS`, and `W_used=4 SMSS`, both branches raise `ssthresh` to `max(8,12)=12 SMSS`. After two idle RTTs, `cwnd` decays `16→8→4 SMSS`; if the sender is not idle but has used only 4 SMSS, `cwnd` becomes `(16+4)/2=10 SMSS`. The branches differ because the second case still has ACKs and a measure of how much data the application actually needed.

Do not repeat the book's statement that the old method was enabled by default in Linux as a claim about current Linux. RFC 7661 later concluded that RFC 2861 did not become a widely used solution, moved RFC 2861 to Historic, and proposed a **new CWV that remains Experimental**. The newer method treats idle and application-limited time uniformly as rate-limited; it uses `pipeACK`, the data acknowledged over an RTT measurement period, to distinguish a recently validated window from one that only reflects past use. For example, `cwnd=16 SMSS` and `pipeACK=6 SMSS` enter the non-validated phase because `6 < cwnd/2`. The sender may preserve its recent window for a bounded interval (the NVP SHOULD NOT exceed five minutes), but ACKs must not grow the window if the sender has not used the current window fully. If newly acknowledged data exceeds half of `cwnd`, the sender can return to the validated phase. When loss occurs in the non-validated phase, RFC 7661 sets `cwnd = max(pipeACK, LossFlightSize)/2` on entering recovery; at recovery's end it subtracts the successfully retransmitted data `R` before halving, with a floor of 1 MSS. After recovery it resets `pipeACK` to undefined so an old sample cannot continue controlling the window. This is an Experimental proposal, not behavior to assume in every TCP stack.

## Bufferbloat

An oversized buffer can hold packets instead of dropping them, preserving throughput while sharply increasing latency. Active Queue Management (AQM) and ECN try to control queues before they fill. QoS or shaping can share capacity according to policy, but cannot create physical bandwidth.

Estimate full-queue delay with `queued bytes × 8 ÷ link bits/s`. If 256 KiB waits on a 250-kbit/s uplink, the last data in that queue may wait about `256 × 1,024 × 8 ÷ 250,000 ≈ 8.4` seconds before transmission. This is the queueing time under the assumptions that the queue is full and the link keeps serving it, not a fixed delay for every packet. A large buffer absorbs short bursts; it causes bufferbloat when a long queue persists.

### AQM and ECN

Drop-tail discards packets only when a queue is full. AQM monitors queues to reduce persistent delay before the buffer is exhausted; endpoint congestion control then adjusts its rate in response to drops or ECN marks. Linux provides `fq_codel`: it separates traffic into flow queues to limit queue monopolization, then uses CoDel to control standing queue delay. Inspect a device with `tc qdisc show dev eth0`; a qdisc manages a host/router queue and is distinct from the TCP sender's controller.

With ECN, sender and receiver negotiate support; a capable router can set the IP CE codepoint instead of dropping a packet. Under RFC 3168, the receiver echoes that mark as ECE in an ACK; the sender reduces its congestion window and then sets CWR on a later data packet to report that it reacted. The sender should not reduce repeatedly for the same window of data just because it received several ECEs. RFC 9768 adds Accurate ECN (AccECN), which gives more precise feedback about the number of marks within an RTT; not every connection or middlebox negotiates this variant. ECN helps only when endpoints and the path preserve its signal. Linux can combine ECN with a qdisc such as `fq_codel`; marking policy and thresholds must match the workload, and enabling ECN alone does not prove the whole path supports it.

## Fairness and multiple flows

Several TCP flows may compete at one bottleneck. Fairness depends on RTT, controller, queue, application, and path. An application opening dozens of connections may get a larger combined share than one using a single flow. When evaluating a system, specify whether fairness is measured per flow, application, or user: equal shares per flow do not automatically produce equal shares per user.

## Tuning and diagnosis

Measure throughput together with RTT/queueing latency, loss, retransmissions, and `cwnd` when tools expose it. Increasing socket buffers does not fix a bottleneck by itself; with a stable RTT, a usable window `W` gives an approximate throughput bound of `W / RTT`; filling bandwidth `B` requires a window covering `B × RTT`. Bottleneck bandwidth, receiver, CPU, and policy impose additional limits. Choose a system-wide congestion controller based on workload and administration, not a universal tip.

### Reading a trace

- Rapid early `cwnd` growth often indicates slow start; later, the controller probes capacity according to its own rules.
- ACK/SACK reports which bytes arrived; the sender combines that feedback with send times to distinguish loss from late delivery.
- RACK-TLP looks for likely packet loss before the sender has to wait for an RTO. An RTO remains necessary when feedback is insufficient to restore progress.
- When reading a trace, put `cwnd`/`ssthresh`, bytes in flight, RTT, ACK/SACK, retransmissions, ECN/CWR, and application sending rate on one timeline. Together, these signals help distinguish an application pause, a growing queue, path probing, fast loss recovery, and a retransmission timeout.

On Linux, inspect the controller for new connections and the registered choices with `sysctl net.ipv4.tcp_congestion_control` and `sysctl net.ipv4.tcp_available_congestion_control`. The kernel, modules, and host policy determine the actual list. Measure throughput, loaded RTT, loss, and fairness on a representative workload before changing controllers. [Modern TCP congestion control](/en/notes/network/tcp-congestion-control-algorithms/) explains CUBIC, BBRv3, and ECN in more detail.

## Summary

- Congestion control limits in-flight data based on network conditions.
- `cwnd` differs from the receive window `rwnd`.
- Slow start grows quickly at first; congestion avoidance adjusts more cautiously.
- After an idle interval, the sender must reconsider `cwnd`; RFC 5681's restart window and the two CWV generations have different status and behavior.
- Loss, ECN, and queueing delay are signals interpreted differently by controllers.
- Loss detection and rate control are separate jobs: RACK-TLP reports loss, and the controller decides how to send.
- AQM manages queues; ECN can mark congestion instead of dropping when supported end to end.
- Fairness depends on controller, RTT, queues, and each application's number of flows.
- Bufferbloat increases latency; throughput alone does not describe quality.

## Check your understanding

**Does TCP congestion control only protect the receiver?** No. Flow control protects the receiver; congestion control protects the network.

**Is all loss caused by an overloaded router?** No. Link errors, wireless conditions, and devices can also cause loss. Reordering can make a sender infer loss even when the data only arrived out of order.

**Will a larger socket buffer always speed up downloads?** No. It may only increase memory use or queueing latency.

**Can a server always reuse a large old `cwnd` when it receives an HTTP request after being quiet?** No. The request does not show that the sender recently transmitted over its outbound path; RFC 5681 limits the restart window if the sender has been idle for more than one RTO.

**How much new data can be sent with `cwnd=10 SMSS`, `rwnd=8 SMSS`, and `FlightSize=7 SMSS`?** The limit is 8 SMSS; after subtracting the 7 SMSS already in flight, at most 1 SMSS can be added.

**What is the BDP of a 100-Mbit/s path with a 40-ms RTT?** `100,000,000 × 0.040 ÷ 8 = 500,000` bytes, or about 357 1,400-byte segments. In stable conditions this is an estimate for keeping the bottleneck busy, not a promise about application throughput.

## Read next

TCP keepalive and application heartbeats detect inactive peers, with different timing and purposes.
