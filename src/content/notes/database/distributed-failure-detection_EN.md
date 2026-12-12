---
title: "Failure Detection: Heartbeats, SWIM, Phi, and Gossip"
category: "Database"
description: "See how distributed systems detect that a process may have stopped, and why every result depends on network assumptions."
updated: 2026-10-27
translationKey: "database/distributed-failure-detection"
---

Suppose node A pings B and receives no reply within one second. Do we know that B has stopped? No. B may have crashed, but it may also still be running while the request or reply is delayed. A failure detector turns incomplete observations into a usable judgment: a node is **suspected** or considered reachable.

That choice creates a tradeoff. Detecting quickly may let the system move work sooner, but it can exclude a healthy node by mistake. Waiting longer can reduce false suspicions while increasing recovery time. In an asynchronous model with no known upper bound on network delay, a timeout cannot prove a crash.

## Completeness and accuracy

A failure detector does not directly observe whether a node has died; it infers state from messages and timing observations. Two groups of properties describe what the detector promises:

| Property | Question | Meaning |
| --- | --- | --- |
| **Completeness** | Will a process that crashed eventually be detected? | Weak completeness requires at least one correct process to suspect it; strong completeness requires every correct process eventually to suspect it. |
| **Accuracy** | Can a correct process be suspected by mistake? | Strict accuracy allows no false suspicion of a correct process; eventual accuracy allows early mistakes but requires them to stop after some stabilization point. |
| **Efficiency** | How long does detection take? | Here this means detection latency, not CPU use or message count. |

A **false positive** is suspecting a correct process; a **false negative** is failing to detect a crashed process. In a purely asynchronous model, a message may be delayed without a known bound. A detector therefore cannot promise both strong completeness and perfect accuracy for every execution: a slow process and a crashed process can produce the same observations. A fast timeout trades lower detection latency for more false suspicions; waiting longer reduces some false positives but lengthens failover.

“Suspect” should be reversible. Liveness means the system eventually makes progress; safety prevents an incorrect decision such as removing the wrong node and allowing two leaders to write. A detector helps make a liveness decision, but the protocol that follows must protect safety. Some protocols can still progress despite infinitely many detector mistakes if their other assumptions hold; that does not make each suspicion true.

## Ping, heartbeat, and timeout

With a **ping**, A actively asks B and waits for an acknowledgment. With a **heartbeat**, B periodically sends a signal itself. Either can be implemented with request/response messages; the distinction is who initiates the check.

For example, B sends a heartbeat every 500 ms. A marks B suspect if no heartbeat arrives for 1.5 seconds. A 1.7-second garbage-collection pause makes A suspect B even though B is still running. Raising the threshold to five seconds reduces this case but delays crash detection. A fixed timeout also cannot reflect network delays that change with load.

A deadline detector is straightforward: record the last heartbeat time and compare it with a deadline. Once the deadline passes, invoke a callback to alert or start failover. That callback should not grant write authority to a replacement leader unless the system also fences the old authority.

## Indirect probes and outsourced heartbeats

A failure may be on the A–B path rather than at B. In SWIM, an **indirect probe** checks another route: A first pings B directly; if it times out, A asks a few random peers, C and D, to ping B. A peer that receives a reply forwards the ACK to A. B may be unreachable directly from A but reachable through C.

A simplified probe round is:

1. A sends `PING(B)`.
2. No `ACK` arrives before the deadline, so A sends `PING_REQ(B)` to a few peers.
3. C tries `PING(B)`; if B replies, C forwards an indirect ACK to A.
4. If all probes fail, A disseminates `suspect(B)` rather than immediately turning the first timeout into membership removal.
5. SWIM keeps a suspicion interval so B can refute the suspicion. If B is alive, it can send an `alive` message with a newer incarnation number; if no refutation arrives before the deadline, the membership protocol may mark B failed and disseminate the update.

This observes reachability over several paths; it does not prove that a process is healthy in every respect. More peers increase the chance of finding a good path, but also add messages and waiting time. SWIM also uses randomized probing to avoid every node continuously broadcasting heartbeats to the whole group.

| Time | Detector at A | Database/client path |
| --- | --- | --- |
| `t=0` | A sends a ping; B is slow because the probe response is waiting in a queue. | B is still processing some database work through another worker/path. |
| `t=1.5s` | The deadline expires, so A marks B `suspect`. | Another client may still send an UPDATE to B and receive a successful COMMIT over a separate path. |
| After timeout | A asks C to ping B; B replies to C; C forwards the ACK to A. | The client's request does not automatically depend on A's local judgment. |
| On indirect ACK | A retracts its local suspicion or returns B to reachable. | Without an indirect ACK, the status may be gossiped and B may still refute it with a newer incarnation. |

```mermaid
sequenceDiagram
    participant A as A · detector
    participant B as B · database node
    participant C as C · peer
    participant U as Another client
    A->>B: PING(B)
    Note over A,B: B is slow; probe response is queued while another client path may still work
    Note over A: Deadline expires · local state = suspect
    U->>B: UPDATE row
    B-->>U: COMMIT succeeds
    A->>C: PING_REQ(B)
    C->>B: PING(B)
    B-->>C: ACK
    C-->>A: Indirect ACK from B
    Note over A: Retract suspicion per protocol; probe does not decide client's commit
```

This shows how a detector can suspect a slow node while another client still writes successfully. There is no contradiction: the detector observes its own probe and deadline; the database may retain enough capacity to serve some writes through another worker or path.

## Phi-accrual: a suspicion level instead of a hard threshold

A fixed timeout says, “suspect after 1.5 seconds.” A phi-accrual detector returns a **continuous suspicion level**; the application chooses the threshold and action. The implementation described in the book keeps a fixed-size window of heartbeat intervals, estimates their mean and variance under a distribution assumption (often an approximation to a normal distribution), then asks: how unusual is the current silence compared with recent observations?

One common representation is:

`φ(t) = -log10(P(T > t))`

Here, `T` is the distribution of heartbeat inter-arrival times, and `t` is the time elapsed since the last heartbeat. `P(T > t)` is a tail probability: according to the sample, the next heartbeat still has not arrived after time `t`. The smaller that probability, the higher phi becomes. Phi is **not the true probability that a process crashed**; it is a scale for how unusual the silence is under the detector's model and observations.

For illustration, suppose heartbeat intervals are approximately normal with a mean of 0.5 seconds and a standard deviation of 0.1 seconds. These are assumed values to explain the formula, not recommended settings:

| Current silence `t` | Distance from mean | Approx. `P(T > t)` | Approx. `φ(t)` |
| ---: | ---: | ---: | ---: |
| 0.5 s | 0σ | 0.5 | 0.30 |
| 0.8 s | 3σ | 0.00135 | 2.87 |
| 0.9 s | 4σ | 0.000032 | 4.50 |

If the application chooses a threshold of phi=4, this assumed sample only shows why 0.9 seconds of silence is more suspicious than 0.5 seconds; it does **not prove** that the process died. A long-tailed delay distribution, sudden workload change, a window that is too small, or a poor distribution fit can make the estimate wrong. A higher threshold usually reduces false suspicions but makes reactions slower.

The mechanism can be separated into three parts: **monitoring** collects heartbeats/response times; **interpretation** produces a suspicion level; **action** decides whether to alert, shed load, or start a recovery protocol. The same phi value may be enough for a dashboard warning but not enough to remove a node from a quorum. Separating interpretation from measurement lets policy reflect the consequence of each action.

## A heartbeat detector without timeouts

The book also describes a timeout-free research approach: processes propagate heartbeats with their paths and counters over fair links. A fair link guarantees that if a message is sent across it infinitely often, infinitely many such messages eventually arrive. The assumptions are that every pair of healthy processes has a fair path between them and every process knows the full membership. Under these conditions, relative counters can reveal progress even when a direct connection is faulty.

A heartbeat carries a unique ID and a list of processes it has visited. When a process receives an unseen heartbeat, it increments counters for the processes in that path, adds its own ID, and forwards the heartbeat to neighbors not already in the path. Once the path includes the full membership, that heartbeat need not propagate further. The ID lets nodes discard duplicate messages; the path identifies which processes contributed to forwarding the information.

For example, A cannot send directly to C, but A–B and B–C are fair links. A heartbeat can still travel along A–B–C through the group and carry path/counter information that lets nodes update their observations of progress; the failed A–C link does not imply that C has stopped. This mechanism does not use a deadline to declare suspicion. It relies on fair paths and comparing accumulated counters, so when a process really stops, its progress eventually differs from that of active processes.

The tradeoff is a strong set of assumptions: complete membership, fair links, and enough propagated heartbeat information to compare progress. The point is that “no clocks” does not make the problem disappear; it replaces timeouts with assumptions about paths, topology, and progress. This approach is useful for understanding system models, but should not be copied into a cluster with dynamic membership without checking those assumptions.

## Gossip: combining multiple views

SWIM separates two jobs that are often combined: **detecting** an unresponsive process and **disseminating** membership changes. Its detector uses randomized probing; `suspect`, `alive`, or `failed` state is piggybacked on ping/ACK messages and spread through infection-style gossip. SWIM deliberately allows membership lists at different nodes to differ at the same moment; this is weakly consistent membership.

In the book's model, each node exchanges state with a random peer periodically. The amount of exchange is bounded so a node does not send the full table to the entire cluster every round. In return, updates do not appear everywhere at once; they take time to converge and create background traffic. Actual load and detection time depend on group size, period, number of peers probed, gossip limits, packet loss, and suspicion handling; paper measurements are not a guarantee for every configuration.

Each node keeps a state table such as heartbeat/incarnation counters and last-update times. Periodically, a node increments its own counter, chooses a peer to exchange part of the table with, and merges the state it receives. If B's counter does not advance under the timeout policy, nodes may gradually mark B suspect; newer information can refute an older report.

Suppose A cannot reach C directly, but B continues to receive C's heartbeat. B can spread C's newer state to A. A should not conclude C died from the A–C link alone. Incarnation or sequence numbers help identify stale reports and give a living process a chance to refute suspicion. Still, peers may temporarily hold different views; gossip is dissemination, not an immediate consensus decision.

Gossip avoids a full-cluster broadcast at every interval but is not free: updates converge gradually, and congestion may delay many heartbeats at once. The original SWIM paper separates failure detection from membership dissemination and describes weakly consistent membership; do not interpret convergence or load measured in one experiment as a lasting guarantee for every cluster.

## Spreading failure through silence: FUSE

Another design in the book is FUSE. Instead of sending a failure notice to every process, processes are organized into groups and use their ability to answer pings to spread the incident. If A cannot receive a reply from B, A also stops answering pings from other members. They then observe the silence and propagate the group state.

This turns an individual failure into a group signal that members can eventually observe, even when direct notifications have difficulty crossing a partition. But a broken link can trigger a chain reaction as if the group itself had a problem. The cost of “everyone learns” is that several members may become unavailable to the application. This only fits when the application defines group failure that way and accepts the availability tradeoff.

## Detector output is not authoritative membership

A failure detector usually returns a local observation: `alive`, a phi score, or `suspect(B)` from node A's perspective. Another peer may not have observed the same thing. SWIM gossip disseminates state and eventually converges under its protocol assumptions, but its membership list remains weakly consistent; it does not automatically become one authoritative voter configuration for consensus.

For a database that uses membership to decide quorum, changing the voter set must go through a separate configuration protocol with commit and safe-transition rules. A detector can suggest “start considering B,” but should not itself remove B from quorum or grant write authority to another node. A consensus/replicated-log protocol decides which entries commit; the write recipient must check a term/epoch or fencing token if the old node can still send requests.

The algorithms in this chapter assume processes do not intentionally lie about themselves or their neighbors; they are not Byzantine failure detectors. Separating `alive`, `suspect`, and `failed` also prevents one timeout from immediately removing a member. In SWIM, a node may refute suspicion with a newer incarnation number; if old state is still being gossiped, the protocol needs a newer version so states merge under a clear rule.

Track heartbeat intervals, timeout/phi, the number of refuted suspicions, membership dissemination time, leader changes, and failover duration. A simple “nodes up” count hides disagreeing detectors and clusters that flap because of slow networks.

*Database Internals*, Ch.9 PDF pp.314–326, covers failure detectors, ping/heartbeat, timeout-free counters, outsourced heartbeat/SWIM, phi-accrual, gossip, and FUSE. See also the [original SWIM paper](https://www.cs.cornell.edu/projects/Quicksilver/public_pdfs/SWIM.pdf) and the [phi-accrual paper](https://dspace.jaist.ac.jp/dspace/bitstream/10119/4784/1/IS-RR-2004-010.pdf).

## Check your understanding

**Does a timeout prove that a process crashed?** No. In an asynchronous network, a live but slow process can produce the same observation as a stopped process.

**Does being suspected mean a node is removed from the voter set?** No. A detector returns a local observation; membership dissemination may be weakly consistent, while changing the voter set requires a configuration protocol with safety rules.

**What usually changes when the phi threshold rises?** The detector waits for a longer silence before reporting high suspicion; this usually reduces false suspicions but delays crash reactions.

**Why might a client still write successfully while a detector suspects the node?** The detector may observe one slow network path while another client/database path still works. Suspicion does not cancel a transaction or prove that the node cannot serve writes.
