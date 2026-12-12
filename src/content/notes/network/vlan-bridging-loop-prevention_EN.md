---
title: "VLANs, Bridges, and How STP Prevents Layer 2 Loops"
category: "Network"
tags: ["network", "vlan", "switching", "stp"]
description: "Learn how VLANs and bridges work, then calculate how STP chooses the root, primary paths, and backup ports in a looped switch topology."
updated: 2026-10-28
translationKey: "network/vlan-bridging-loop-prevention"
---

A VLAN divides one physical switch into logical broadcast domains. An access port usually connects an endpoint to one VLAN; a trunk carries multiple VLANs between switches using 802.1Q tags. A VLAN segments Layer 2 traffic, but it does not encrypt traffic or replace routing and firewalls.

## Why does a bridge need spanning tree?

A switch is a multiport bridge: it learns source MAC addresses to determine which port leads to a device, then forwards a frame through an appropriate port. If switches are connected in a loop, a broadcast can return to its starting point and be copied repeatedly. Ethernet frames have no TTL that would stop this. At the same time, switches may repeatedly learn a MAC address on different ports; this is called MAC flapping.

STP does not find loops by inspecting each data frame. Bridges exchange BPDUs to describe the topology and agree on a loop-free tree for data forwarding. Ports that the tree does not need can remain physically connected and receive BPDUs, but they do not forward data frames. The network therefore keeps backup paths available for a topology change.

## What do BPDUs help switches agree on?

A Configuration BPDU carries information such as the Bridge ID the sending switch believes is the root, the sender's path cost to that root, the sender's Bridge ID, the sending port's Port ID, and timers. Switches compare this information so that bridges in the same spanning-tree instance converge on a consistent topology.

A Bridge ID is formed from a priority, a system-ID extension when used, and a MAC address. The lower Bridge ID wins. A lower numerical priority therefore has higher priority; if priorities match, the remaining identifier, usually the MAC address, decides.

STP selects roles in two steps:

1. **Choose the root bridge.** The bridge with the lowest Bridge ID becomes the reference point for calculating paths in the spanning tree.
2. **Choose root and designated ports.** Each non-root switch selects exactly one root port: the port with the lowest total path cost to the root. On each LAN segment, the bridge with the best path information to the root owns the designated port and sends the BPDU that represents that segment.

Path cost is a value assigned by STP to a path; it is not a latency measurement. Its default is usually related to interface speed, but the exact calculation and values depend on protocol mode, configuration, and equipment.

When candidates have equal cost, STP compares additional BPDU information: the sending bridge's Bridge ID, the sending port's Port ID, and finally the receiving port's Port ID. Equal cost therefore does not mean the protocol chooses at random.

## Calculate a tree for a small topology

Suppose four switches, A, B, C, and D, have Bridge IDs ordered `A < B < C < D`. The two-way link costs are shown below. These are example values for working through the calculation, not a standard cost table based on link speed:

| Link | STP path cost |
| --- | ---: |
| A–B | 4 |
| A–C | 4 |
| B–C | 4 |
| B–D | 20 |
| C–D | 4 |

First, A has the lowest Bridge ID, so it is the root. B and C each reach A directly at cost 4, so each selects its port toward A as its root port. D has two paths to the root:

- Through C: `4 + 4 = 8`.
- Through B: `4 + 20 = 24`.

D selects its port toward C as its root port because 8 is lower than 24.

Next, consider each segment. On A–B and A–C, A's port is designated, while the port at the other end is a root port. On C–D, C's cost to the root is 4 and D's is 8, so C has the designated port and D has the root port. On B–D, B's cost is 4 and D's is 8, so B has the designated port; D's port is the backup path.

On B–C, both bridges have a root cost of 4. B has the lower Bridge ID, so B's port on B–C is designated, while C's port on B–C is an alternate port in RSTP. In classic STP, C's port is non-designated and in the blocking state.

The active forwarding tree consists of A–B, A–C, and C–D. On segments B–C and B–D, a port at one end does not forward data, so the topology has no loop. The precise description is that **the port on that side** is prevented from forwarding data; the cable remains connected and the backup port can still receive BPDUs.

## Port role and port state describe different things

A **role** explains what a port does in the tree. A **state** explains whether it is learning MAC addresses or forwarding data frames.

| RSTP role | Meaning | Typical stable state |
| --- | --- | --- |
| Root | The best path from a non-root switch toward the root | Forwarding |
| Designated | The port selected to represent a segment | Forwarding |
| Alternate | A backup path to the root through another bridge | Discarding |
| Backup | A backup port on a bridge connected to the same segment | Discarding |

In classic STP, a port that is becoming active commonly moves through **blocking → listening → learning → forwarding**. Blocking does not forward data frames but still processes BPDUs. Listening participates in protocol exchange but does not learn MAC addresses. Learning starts to learn source MAC addresses but still does not forward data frames. Forwarding both learns MAC addresses and forwards frames. Disabled means the port does not participate in spanning tree.

RSTP keeps roles and states separate and consolidates non-forwarding behavior into **discarding**; **learning** and **forwarding** remain. This is why documentation can call the same port an alternate role and a discarding state: the terms describe two different properties.

## Classic STP and RSTP converge differently

In classic STP, after a port becomes eligible to forward, it waits in listening and then learning. With the classic model's default 15-second Forward Delay, just those two steps can take about 30 seconds; detecting a loss of root information may also require waiting for Max Age. So 30 seconds is not a fixed total for every failure.

RSTP can transition a port faster through a **proposal/agreement** exchange on a point-to-point link. A switch sends a proposal; the switch receiving new information synchronizes its non-edge ports to cut the loop first, then sends an agreement. After receiving the agreement, the appropriate ports can enter forwarding without waiting through both Forward Delay intervals. If the peer does not support this mechanism or the link is unsuitable, convergence may take longer.

A port connected to a host is often configured as an **edge port**, allowing it to enter forwarding quickly because a host does not create a bridge loop. Edge mode is appropriate only when the far end really is an endpoint. BPDU Guard is commonly enabled with edge mode so that a port is disabled if it unexpectedly receives a BPDU, instead of allowing an unknown switch to affect the topology.

MSTP maps multiple VLANs to one spanning-tree instance to reduce the number of trees to manage. VLAN mapping and modes such as PVST/Rapid PVST differ across switch ecosystems; in operation, verify that both ends of a trunk use compatible modes and instance mappings.

## How to investigate a real network problem

When clients lose connectivity after a redundant link is added, check these in order:

1. Do the access-port VLAN and the allowed/native VLAN on the trunk match at both ends?
2. Is the Root Bridge ID the expected device?
3. Are the root path cost and root port on each switch reasonable?
4. Which ports are designated, alternate, or backup, and what are their states?
5. Did a topology change, port flap, or BPDU Guard action just occur?
6. Are devices on the link running compatible STP/RSTP modes and instance mappings?

A VLAN is a broadcast boundary according to switch configuration; it is not an encryption boundary. Controlling traffic between VLANs requires appropriate routing and policy.

## Summary

- Layer 2 loops can multiply broadcasts and cause MAC table flapping; Ethernet frames have no TTL.
- STP uses BPDUs to select the root, root ports, and designated ports; extra ports remain available as backups.
- STP controls each port's state; it does not “turn off an entire cable.”
- RSTP can converge quickly through proposal/agreement on a suitable link; edge ports are only for connections that cannot create a bridge loop.
- VLANs divide broadcast domains but do not encrypt traffic.

## Check your understanding

**1. Why does D choose C–D even though there is a direct link to B?**

The D–C–A path costs `4 + 4 = 8`; D–B–A costs `20 + 4 = 24`. A root port is selected by total cost, not hop count or whether a link is direct.

**2. Which bridge has the designated port on segment B–C in the example?**

B and C both have a root path cost of 4, so compare Bridge IDs. B's is lower; B's port is designated and C's is alternate/discarding in RSTP.

**3. On B–D, does the whole link or only one port stop forwarding data?**

Only D's port is in the alternate/discarding state. B's port remains designated and can forward data on the segment.

**4. Why does classic STP not immediately activate a backup port?**

A port needs enough topology information to avoid creating a temporary loop; it moves through listening and learning before forwarding. RSTP uses a handshake to confirm safety more quickly on a suitable link.

**5. Does RSTP always transition a port immediately?**

No. Rapid transition depends on the link type, peer, port states, and configuration. If proposal/agreement does not complete, the port may need to converge more slowly.

## Further reading

- [Cisco IOS XE: STP roles, BPDUs, and port states](https://www.cisco.com/c/en/us/td/docs/switches/lan/c9000/lyr2-fwd/stp/stp-configuration-guide/m-stp.html)
- [Cisco: how RSTP uses proposal/agreement and edge ports](https://www.cisco.com/c/en/us/support/docs/lan-switching/spanning-tree-protocol/24062-146.html)
- [Linux kernel: Ethernet bridge and STP](https://docs.kernel.org/networking/bridge.html)
