---
title: "VLAN Access/Trunk Ports and Spanning Tree"
category: "Network"
tags: ["network", "ethernet", "vlan", "switching"]
description: "Understand access ports, 802.1Q trunks, and spanning tree, which prevents Layer 2 loops in redundant topologies."
sources:
  - title: "IEEE 802.1Q-2022: Bridges and Bridged Networks"
    url: "https://standards.ieee.org/ieee/802.3/802.1Q/10323/"
  - title: "Cisco IOS XE: Configure VLAN Trunks"
    url: "https://www.cisco.com/c/en/us/td/docs/switches/lan/c9000/lyr2-fwd/vlan/vlan-configuration-guide/configure-vlan-trunks.html"
  - title: "Cisco: VLAN 0 Priority Tagging Support"
    url: "https://www.cisco.com/c/en/us/td/docs/switches/connectedgrid/cg-switch-sw-master/software/configuration/guide/vlan0/b_vlan_0.html"
  - title: "Linux kernel: Ethernet Bridging"
    url: "https://docs.kernel.org/networking/bridge.html"
  - title: "Linux man-pages: bridge(8)"
    url: "https://man7.org/linux/man-pages/man8/bridge.8.html"
updated: 2026-10-29
translationKey: "network/vlan-trunk-spanning-tree"
---

VLANs divide a switch fabric into logical broadcast domains. An access port usually connects an endpoint to one VLAN; a trunk carries multiple VLANs between switches, routers, or hypervisors. A mismatch between the two ends can put frames in the wrong VLAN or drop them.

## 802.1Q tags

An Ethernet trunk usually adds a VLAN ID tag to a frame. Native VLAN and untagged-traffic behavior depend on vendor configuration; a mismatch can create a security gap or difficult-to-diagnose connectivity. A VLAN ID has meaning at Layer 2; communication between VLANs requires Layer 3 routing and policy.

An 802.1Q tag adds 4 bytes between the source MAC address and EtherType: the TPID identifies the tag, while Tag Control Information contains a 3-bit PCP priority marking, a 1-bit DEI discard-eligibility indicator, and a 12-bit VID. VID 0 is used for a priority tag without a regular VLAN assignment; VID 4095 is reserved, so the commonly usable VLAN range is 1–4094. A priority marking does not guarantee QoS: devices along the path must map it and apply corresponding policy. The tag increases Layer 2 frame size but typically does not change the IP MTU configuration of 1500 payload bytes.

PCP has eight encoded values, from 0 through 7. They represent priority levels that devices may use in queueing policy; a higher number does not create bandwidth or guarantee latency by itself. VID 0 lets a frame carry PCP without specifying an ordinary VLAN: the receiving port still classifies it according to its port configuration, such as its PVID.

## Trace a frame across access–trunk–access

Suppose hosts A and B both belong to VLAN 10 but connect to different switches. A's access port assigns its incoming frame to VLAN 10; the trunk between switches allows VLAN 10; and B's access port also belongs to VLAN 10. Assume B's MAC address has already been learned so we can focus on how the frame retains its VLAN.

```text
Host A ── untagged frame ── SW1 ══ VID 10 frame ══ SW2 ── untagged frame ── Host B
          access VLAN 10       trunk: allows VLAN 10       access VLAN 10
```

| Hop | How does the switch interpret the VLAN? | Frame on the link |
| --- | --- | --- |
| A → SW1 access port | The port classifies the untagged frame into VLAN 10 according to its access/PVID configuration. The switch learns the source MAC in VLAN 10. | Untagged from A to SW1. |
| SW1 → trunk | SW1 sends the frame only if the trunk allows VLAN 10 and the port is forwarding. With native VLAN 99, VLAN 10 is sent with VID 10 under the common trunk configuration. | 802.1Q VID 10 tag present. |
| Trunk → SW2 | SW2 reads VID 10, checks the trunk's membership/allowed list, then learns the source MAC in VLAN 10. | VID 10 tag remains on the trunk link. |
| SW2 → B | The access port selects VLAN 10; the switch commonly removes the tag when sending to an endpoint. Host B does not need to know the VLAN ID. | Untagged from SW2 to B. |

If VLAN 10 is absent from the allowed list, the frame stops at the trunk even though SW1 learned A's MAC when it received the frame. If the two trunk ends use different native VLANs, a frame sent untagged by one end may be assigned to a different VLAN by the other. How a native VLAN is tagged can vary by device configuration; check VLAN membership, allowed lists, native VLAN, and STP state at both ends instead of checking only whether the link is up.

On a Linux bridge, VLAN filtering must be enabled for the bridge to consider both the VLAN ID and MAC when forwarding; filtering may be disabled by default. `bridge vlan show` displays VLAN entries by port. For an entry, `pvid` assigns an ingress untagged frame to that VLAN, while `untagged` requests that frames in the VLAN leave the port without a tag. These are Linux bridge/iproute2 semantics; other switch vendors may use different command names and defaults.

## Loops and spanning tree

Redundant links between switches create Layer 2 loops: broadcasts can circulate and multiply, while MAC tables flap. Spanning Tree Protocol (STP) exchanges BPDUs and selects a loop-free topology, placing some ports into a blocking or discarding state. If the root bridge or port role changes, the topology reconverges.

RSTP converges faster than classic STP in many cases. PortFast or edge mode brings host-facing ports up quickly, but enabling it on a switch-to-switch link can create a loop; BPDU Guard commonly protects edge ports.

## Troubleshooting

Check VLAN membership, allowed VLAN lists on trunks, native VLAN, STP root and port state, MAC tables, and counters at both ends. A host packet capture may not show tags because of NIC offload; a switch mirror/SPAN port or temporarily disabling offload may be necessary.

## Check your understanding

**Does a VLAN route between subnets by itself?** No.

**Does a trunk always tag every frame?** Native or untagged behavior depends on configuration.

**Do redundant Layer 2 links always improve reliability without side effects?** No; loop prevention is needed.

**SW1 learned A's source MAC in VLAN 10, but B does not see ARP across the trunk. If the trunk's allowed list contains only VLAN 20, where does the frame stop?** At the trunk, which does not carry VLAN 10. A switch can learn a MAC when it receives the frame on the access port before deciding not to send VLAN 10 across the trunk; check membership/allowed lists before diagnosing IP.

## Further reading

Layer 3 routing connects VLANs and applies routes and policy between prefixes.
