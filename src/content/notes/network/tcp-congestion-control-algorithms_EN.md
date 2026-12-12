---
title: "Modern TCP Congestion Control: CUBIC, BBR, and ECN"
category: "Network"
tags: ["network", "tcp", "congestion control", "cubic", "bbr", "ecn"]
description: "Separate loss detection from rate control, then see how CUBIC, BBRv3, ECN, and AQM work together today."
sources:
  - title: "TCP Congestion Control (RFC 5681)"
    url: "https://www.rfc-editor.org/rfc/rfc5681.html"
  - title: "CUBIC for Fast and Long-Distance Networks (RFC 9438)"
    url: "https://www.rfc-editor.org/rfc/rfc9438.html"
  - title: "High-Speed TCP for Large Congestion Windows (RFC 3649, Experimental)"
    url: "https://www.rfc-editor.org/rfc/rfc3649.html"
  - title: "Limited Slow-Start for TCP (RFC 3742, Experimental)"
    url: "https://www.rfc-editor.org/rfc/rfc3742.html"
  - title: "TCP Vegas: End to End Congestion Avoidance on a Global Internet (SIGCOMM 1994)"
    url: "https://doi.org/10.1145/190314.190317"
  - title: "FAST TCP: Motivation, Architecture, Algorithms, Performance (2004)"
    url: "https://authors.library.caltech.edu/records/c3vmh-t3e61"
  - title: "A Compound TCP Approach for High-Speed and Long-Distance Networks (2006)"
    url: "https://www.microsoft.com/en-us/research/publication/a-compound-tcp-approach-for-high-speed-and-long-distance-networks/"
  - title: "TCP Westwood: Bandwidth Estimation for Enhanced Transport over Wireless Links (MobiCom 2001)"
    url: "https://doi.org/10.1145/381677.381704"
  - title: "BBR Congestion Control (IETF Internet-Draft)"
    url: "https://datatracker.ietf.org/doc/draft-ietf-ccwg-bbr/"
  - title: "Google BBRv3 source and test release"
    url: "https://github.com/google/bbr/tree/v3"
  - title: "HyStart++: Modified Slow Start for TCP (RFC 9406)"
    url: "https://www.rfc-editor.org/rfc/rfc9406.html"
  - title: "Data Center TCP (DCTCP): TCP Congestion Control for Data Centers (RFC 8257)"
    url: "https://www.rfc-editor.org/rfc/rfc8257.html"
  - title: "Specifying New Congestion Control Algorithms (RFC 9743)"
    url: "https://www.rfc-editor.org/rfc/rfc9743.html"
  - title: "More Accurate Explicit Congestion Notification Feedback in TCP (RFC 9768)"
    url: "https://www.rfc-editor.org/rfc/rfc9768.html"
  - title: "The Addition of Explicit Congestion Notification (ECN) to IP (RFC 3168)"
    url: "https://www.rfc-editor.org/rfc/rfc3168.html"
  - title: "IETF Recommendations Regarding Active Queue Management (RFC 7567)"
    url: "https://www.rfc-editor.org/rfc/rfc7567.html"
  - title: "Linux IP sysctl documentation"
    url: "https://docs.kernel.org/networking/ip-sysctl.html"
updated: 2026-10-29
translationKey: "network/tcp-congestion-control-algorithms"
---

TCP congestion control is how a sender adjusts the amount of data it injects into the network so it can use available capacity without allowing queues to grow indefinitely. To understand current algorithms, separate four jobs that are often lumped together: **measuring signals**, **detecting packet loss**, **choosing a sending rate**, and **managing queues**.

| Job | Typical component | Question it answers |
|---|---|---|
| Measure signals | TCP sender/receiver | How many bytes were delivered? What is the RTT? Was there loss or an ECN mark? |
| Detect loss | RACK-TLP or another TCP mechanism | Which packet was likely lost, and how long should the sender wait before ruling out reordering? |
| Control the sending rate | Reno, CUBIC, BBR | How much data should remain in flight, and how far apart should packets be sent? |
| Manage queues | AQM and a qdisc on a router/host | How can the system avoid persistent queues, high delay, and bursts of drops? |

One component does not replace another. For example, **RACK detects loss; it is not a congestion controller**. The active controller decides how to adjust the window or sending rate after receiving that signal.

## Reno as a reference point

Reno uses additive increase and multiplicative decrease (AIMD): when it sees no congestion, it grows its window gradually; after a congestion signal, it reduces the window. Slow start probes quickly at the beginning, while congestion avoidance increases by roughly one SMSS per RTT. This remains a useful standards-based reference for understanding signals and comparing controllers; widely deployed implementations can adjust the window by different rules.

In Reno, an ACK both confirms data and gives the sender an opportunity to send more. Loss is commonly used as a congestion signal, but loss alone cannot tell the sender whether the cause was a full queue, a link error, or reordering. ECN adds a clearer signal: a router can mark congestion as a queue becomes concerning instead of waiting for a drop.

## CUBIC: probe capacity with a curve

CUBIC is a TCP congestion controller specified in [RFC 9438](https://www.rfc-editor.org/rfc/rfc9438.html) and widely deployed across major operating systems. It remembers the congestion-window size immediately before the most recent congestion event, called `Wmax`, then adjusts `cwnd` based on elapsed time since that event.

The core model during congestion avoidance is:

```text
W_cubic(t) = C × (t − K)^3 + Wmax
K = cuberoot(Wmax × (1 − β) / C)
```

`t` is the time since the last window adjustment; `C` shapes the curve; `β` is the fraction of the window retained after a congestion event. RFC 9438 recommends `C = 0.4` and `β = 0.7`. The curve has two parts: while `cwnd` is below `Wmax`, CUBIC slows its growth as it approaches the previous congestion point; around that point, the window stays nearly flat; beyond it, the window grows faster to probe for additional capacity.

On paths with a small BDP and short RTT, Reno can use capacity well without aggressive growth. CUBIC therefore has a Reno-friendly region to avoid being overly aggressive under those conditions. CUBIC also accounts for application-limited flows, so time when the application is not sending does not create artificial window growth. RFC 9438 recommends HyStart++ for slow start to reduce overshoot near the beginning of a connection.

Do not infer that CUBIC is the default controller from an operating-system name. Kernel configuration, loaded modules, and host policy all affect the actual choice.

## Other design approaches and what they teach

Reno and CUBIC mainly treat packet loss as a sign that the network is overloaded. Other research asks whether a sender can detect a growing queue before packets are dropped, or estimate capacity from ACK timing to respond better on a long-distance path. These approaches help explain why a controller chooses one signal over another. Their inclusion does not mean every current operating system implements or enables them.

| Approach | Main signal or idea | What to keep in mind |
|---|---|---|
| HighSpeed TCP (HSTCP) | Adjusts AIMD's increase and decrease according to window size; at large windows it increases more aggressively and reduces less than Reno. | Targets paths with a large bandwidth-delay product. RFC 3649 labels it Experimental; greater aggressiveness also makes fairness against Reno flows something to evaluate. |
| Limited Slow Start | Limits the amount of growth per RTT once the window is very large, instead of continuing to double the entire window. | This modifies slow start to reduce overshoot and the burst of data injected while probing a high BDP; RFC 3742 is also Experimental. |
| BIC and CUBIC | BIC probes around the window that previously caused congestion using search-like steps; CUBIC uses a time-based curve to probe more smoothly around that point. | They belong to a design line for large windows. Do not read the book's historical account as a ranking or a statement about today's defaults. |
| Vegas and FAST | Track the difference between expected throughput at baseline RTT and measured throughput at current RTT to estimate data waiting in a queue. | They can react before loss occurs, but results depend on the quality of `baseRTT`, the path, and competing flows. FAST developed delay-based control for high-speed, long-delay paths. |
| Westwood | Estimates bandwidth from ACKs; after congestion, combines that estimate with baseline RTT to choose `ssthresh` instead of relying only on a fixed reduction factor. | ACK compression, an asymmetric ACK path, and route changes can make the estimate inaccurate. |
| Compound TCP (CTCP) | Combines a loss-based window with a delay-based component; the total amount of data in flight remains bounded by the receiver's advertised window. | It aims to use high-BDP paths while using delay as an additional queue signal. This is a specific research/implementation design, not an inherent default property of TCP. |

### Work through Vegas's queue signal

Assume the window is measured in packets, `cwnd = 100`, the smallest observed baseline RTT is `baseRTT = 40 ms`, and the current RTT is `50 ms`. If the sender still has 100 packets in flight:

```text
expected throughput = cwnd / baseRTT = 100 / 0.040 = 2500 packets/s
measured throughput = cwnd / RTT      = 100 / 0.050 = 2000 packets/s
diff = throughput difference × baseRTT = 20 packets
     = cwnd × (1 − baseRTT / RTT)
```

Under this simplified model, `diff` approximates the amount of data waiting in the queue. Vegas compares it with two thresholds, `α` and `β`: below `α`, it increases the window to use more of the path; above `β`, it decreases the window; between them, it keeps the window roughly steady. With illustrative values `α = 2` and `β = 4`, a value of 20 is above the upper threshold, so the sender reduces its window. These threshold values are examples; actual values and update rules depend on the algorithm and implementation.

The estimate has limits. If the route changes and the old baseline RTT no longer represents the current path, the comparison becomes inaccurate. A delay-based flow may yield queue space before a loss-based flow sees enough loss; at a shared bottleneck, the latter may take most of the capacity. That is why fairness and loaded RTT should be measured alongside throughput.

**Check your understanding:** If a new, longer route raises the true baseline RTT but the sender keeps the old, lower value, will `diff` be overestimated or underestimated? Substitute the baseline into the formula and explain how it affects the decision to increase or decrease the window.

**Answer:** An old `baseRTT` below the true baseline makes `1 − baseRTT / RTT` larger, so `diff` is overestimated. For example, with a current RTT of 60 ms, `cwnd = 100`, and a true baseline of 50 ms, the queue estimate is about 16.7 packets; mistakenly using 40 ms produces about 33.3 packets. The sender may reduce its window too much. This calculation assumes the RTT samples are comparable and omits details such as ACK compression.

## BBRv3: model the path and control the sending pace

BBR estimates the path from the rate at which data is actually delivered, RTT, and loss. It then controls two related but distinct quantities:

- **Pacing rate**: how far apart to send packets so their arrival rate at the bottleneck stays near the sender's capacity estimate.
- **In-flight data**: how much unacknowledged data to keep on the path, avoiding both an idle link and excessive queue buildup.

In the [current IETF description of BBRv3](https://datatracker.ietf.org/doc/draft-ietf-ccwg-bbr/), a connection begins in `STARTUP` to ramp up and find bandwidth; `DRAIN` reduces data remaining in the queue; the `PROBE_BW` phases slow down, cruise, refill, and speed up in turn to search for more capacity; `PROBE_RTT` briefly reduces in-flight data to remeasure the baseline RTT. Each phase handles a different measurement or control problem rather than simply increasing or decreasing `cwnd` in response to loss.

BBRv3 uses delivery-rate, RTT, and loss samples over multiple time scales to balance throughput, queue pressure, and bandwidth sharing. The current IETF description is an Internet-Draft, not a normative RFC. Google's public BBRv3 code is intended for research collaboration and testing. On a Linux host, the name `bbr` in the controller list does not by itself identify the exact variant or version; check the kernel and how it was built.

No controller always performs best. CUBIC, BBRv3, and Reno infer congestion differently; results also depend on RTT, queue discipline, loss, ECN, competing flows, and whether the application sends continuously.

## ECN gives the sender information about queues

With ECN, a router marks an IP packet with `CE` instead of dropping it to signal congestion. The receiver reports the mark in TCP feedback, and the active congestion controller uses that feedback to adjust its rate. Under the classic ECN mechanism in RFC 3168, one signal per RTT is enough for Reno/CUBIC-style controllers that reduce by a fixed factor.

[AccECN (RFC 9768)](https://www.rfc-editor.org/rfc/rfc9768.html) adds more precise feedback, letting the sender learn how many packets were marked within the same RTT. This is useful for controllers that respond to the **extent** of congestion. DCTCP is an example designed for managed data-center networks: it uses the fraction of marked packets to adjust the window, rather than treating one CE mark exactly like a sequence of many marks. DCTCP therefore needs suitable deployment conditions and feedback; do not assume every Internet path behaves like a data center.

ECN works only when both endpoints can negotiate the required mechanism and devices along the path preserve the marks and feedback. Marking thresholds, the controller, and the queue need a coordinated configuration; otherwise, the signal may be lost or misinterpreted.

## Congestion feedback needs careful handling

The sender cannot independently verify every ACK's claim about delivered data. Counting window growth by acknowledged bytes helps prevent ACK division, where a receiver splits feedback for the same amount of data into many small ACKs to make the sender grow too quickly. Implausible duplicate ACKs, premature ACKs, and ECN marks removed along the path can also mislead the sender. TCP therefore needs bounded, standards-based responses to feedback; operators should check that middleboxes preserve ECN and test the controller under the expected traffic and loss conditions.

## AQM manages queues on routers and hosts

Congestion control runs at the sender; Active Queue Management (AQM) manages queues at forwarding devices. Drop-tail begins discarding packets only when a queue is full. AQM monitors queues and can drop or ECN-mark before the buffer is exhausted, giving endpoints an earlier signal and helping avoid persistent delay.

On Linux, `fq_codel` both separates traffic into per-flow queues to limit queue monopolization and uses CoDel to address standing queue delay. Inspect an interface's queue discipline with:

```sh
tc qdisc show dev eth0
```

A qdisc does not choose whether a TCP sender uses Reno, CUBIC, or BBR; the two components have complementary roles and separate configuration. RFC 7567 recommends choosing AQM for the environment rather than applying one algorithm or parameter set to every network.

## Evaluate a controller correctly

High throughput alone does not guarantee a healthy connection: a sender can achieve a high rate while maintaining a deep queue, forcing every application at the same bottleneck to wait. When comparing controllers, measure all of the following:

- goodput and completion time;
- baseline and loaded RTT, to expose queueing delay;
- loss, retransmissions, and timeout frequency;
- fairness among flows with similar and different RTTs;
- recovery time when bandwidth changes, a new flow joins, or the application pauses.

Test with representative bottlenecks and workloads, using the same queue discipline and ECN configuration as the real environment. RFC 9743 emphasizes that evaluating a new algorithm should include throughput, delay, loss, and effects on other flows sharing the path. One benchmark cannot prove that a controller suits every deployment.

On Linux, inspect the controller selected for new connections and the registered choices:

```sh
sysctl net.ipv4.tcp_congestion_control
sysctl net.ipv4.tcp_available_congestion_control
```

The list may vary with kernel configuration and loaded modules. Changing controllers affects new connections and how the host shares bottlenecks; measure the actual workload before applying a change broadly.

## Summary

- Reno/AIMD is a standards-based reference for understanding how the window responds to ACKs and congestion.
- CUBIC remembers `Wmax`, flattens its growth near the previous congestion point, then accelerates to probe for new capacity.
- BBRv3 estimates delivery rate, RTT, and loss to control both pacing rate and in-flight data; its current specification is an Internet-Draft.
- ECN marks congestion instead of waiting for drops; AccECN provides more precise feedback.
- AQM manages queues, while sender congestion control decides how to react to signals.
- Compare algorithms using throughput, delay, loss, and fairness together.

## Check your understanding

**Does RACK-TLP decide how CUBIC reduces `cwnd`?** No. RACK-TLP detects loss; the active controller chooses how the sending rate changes.

**Why is throughput alone insufficient?** A connection can send quickly while leaving a deep queue, greatly increasing RTT for every flow at the same bottleneck.

**Do CUBIC and BBRv3 infer congestion the same way?** No. CUBIC changes its window with a time-based curve after congestion events; BBRv3 builds a model from delivery rate, RTT, and loss, then controls pacing and in-flight data.

**Does the Linux name `bbr` guarantee that BBRv3 is running?** No. The version and implementation depend on the kernel; check the actual kernel rather than relying on the controller name.

## Read next

Read how TCP detects loss and recovers through RACK-TLP, SACK, and RTO to connect a congestion signal to retransmission behavior.
