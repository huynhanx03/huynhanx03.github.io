---
title: "ARP cache, proxy ARP, and spoofing on a LAN"
category: "Network"
tags: ["network", "arp", "security", "lan"]
description: "Analyze ARP cache lifecycles, proxy ARP, and how forged mappings can misdirect traffic."
updated: 2026-10-28
sources:
  - title: "IPv4 Address Conflict Detection (RFC 5227)"
    url: "https://www.rfc-editor.org/rfc/rfc5227.html"
  - title: "Configuring Dynamic ARP Inspection (Cisco)"
    url: "https://www.cisco.com/c/en/us/td/docs/switches/lan/c9000/sec-crypto/fhs-sisf/fhs-and-sisf-configuration-guide/dynamic-arp-inspection.html"
  - title: "ip-neighbour(8)"
    url: "https://man7.org/linux/man-pages/man8/ip-neighbour.8.html"
translationKey: "network/arp-cache-proxy-and-spoofing"
---

ARP resolution does not query on every packet. A host caches IP-to-MAC mappings and refreshes them according to state and timeout. A wrong mapping can send a frame to the wrong device even when the IP route is correct.

The cache commonly distinguishes resolved entries from entries waiting for a reply. If an on-link IP does not exist or is offline, the host may retry the ARP request; the entry remains incomplete or pending, then expires or becomes failed. Retry count, wait time, and displayed neighbor state depend on the OS; inspect the running host’s configuration and neighbor table when diagnosing a problem.

Dynamic mappings are **soft state**: they remain for a while and are discarded or verified again so hardware or topology changes can be reflected. A host also commonly learns the requester's IP/MAC from a valid ARP request, so a request can update its cache without waiting for an IP packet from that requester.

## Proxy ARP

Proxy ARP lets a router answer ARP for a destination beyond its directly connected link, causing the sender to send the frame to the router’s MAC; the router then forwards the packet according to its routing table. The host therefore treats the destination as on-link even though the router will carry the packet to another network. In a capture, a reply for the destination IP with the router’s MAC is a reason to investigate proxy ARP or special configuration; it does not by itself prove an attack. A network using Proxy ARP should document which device answers and which route forwards the traffic.

## Gratuitous ARP and duplicate-address detection

**Gratuitous ARP** is commonly a request where the sender and target IP are the same address the host intends to use. It can help detect conflicts and inform peers of a cache update when a MAC changes. A gratuitous ARP by itself is not a complete conflict-detection procedure.

IPv4 **Address Conflict Detection (ACD)** in [RFC 5227](https://www.rfc-editor.org/rfc/rfc5227.html) distinguishes a probe from an announcement. A probe uses sender IP `0.0.0.0` and the candidate address as the target, so peers do not learn the candidate as an already-used mapping. The standard procedure waits a random 0–1 seconds, sends three probes spaced randomly 1–2 seconds apart, then waits 2 seconds after the final probe to check for a conflict. If the address is unused, the host sends two announcements 2 seconds apart and may begin using the address after the first.

ACD keeps checking for conflicts while the host uses the address. If another device claims the same sender IP, the host may stop using the address immediately; if it needs to keep it, it can send one defensive announcement. If another conflict arrives within 10 seconds, it must not continue broadcasting defensive announcements; it should report/stop using the address according to policy. After ten conflicts, RFC 5227 requires limiting new-address attempts to at most one every 60 seconds. A DHCP client that detects an already-used offered address reports it to the server with DHCPDECLINE.

## ARP spoofing

ARP has no default authentication, and a reply need not answer a request that was just sent. An attacker in the same broadcast domain can send an unsolicited reply advertising its MAC for the gateway IP, causing traffic to pass through the attacker. The attacker may read unencrypted traffic, modify/forward traffic, or cause denial of service. HTTPS with correct certificate validation protects content and service identity, but does not stop an attacker from dropping packets or observing metadata.

For a multi-interface host, a neighbor mapping belongs to its interface and subnet. On Linux, compare `ip neigh show dev eth0` with `ip route get 192.0.2.20` to confirm that the route and neighbor entry use the same path; do not apply one interface's mapping to another.

## Defenses

On supported switches, Dynamic ARP Inspection can compare IP/MAC values in ARP requests and replies against the DHCP snooping binding database; statically addressed devices need a matching policy or ARP ACL. DAI protects only the VLANs and ports where it is correctly configured and trusted. Combine it with DHCP snooping, port controls, and VLAN segmentation; TLS/IPsec protects or authenticates data end to end but does not prevent denial of service.

A static neighbor entry pins a mapping on one host; it does not authenticate a device or prevent a switch from forwarding frames incorrectly. Use it only for a small set of tightly controlled endpoints because network-wide use increases update and failover work.

## Summary

- ARP caching improves efficiency, but mappings have lifetimes and states.
- Proxy ARP answers on behalf of a peer and can obscure topology.
- ARP replies are unauthenticated, so a host on the same LAN can spoof mappings.
- Gratuitous ARP announces a mapping; ACD probe/announcement is a clearer conflict-detection process.
- Switch protection, segmentation, and end-to-end cryptography complement one another.

## Check your understanding

**Does TLS prevent an ARP-spoofing attacker from dropping traffic?** No. TLS can protect content and identity, but an attacker can still cause denial of service.

**Does proxy ARP prove that the host's subnet mask is correct?** No.

**Is static ARP a simple solution at large scale?** No. Mapping administration and failover are difficult.

## Read next

For IPv6, Neighbor Discovery adds RA, NS, and NA messages and has its own security considerations.
