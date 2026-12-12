---
title: "Linux Firewalls: nftables, Chains, and Connection State"
category: "Network"
tags: ["linux", "network", "firewall", "nftables"]
description: "Trace packets through nftables hooks, distinguish input/forward/output, apply stateful policy, and verify changes safely."
updated: 2026-10-28
translationKey: "network/linux-firewall-nftables"
---

nftables is Linux's framework for packet filtering and NAT. The `nft` command sends a ruleset to the kernel, which processes packets at hooks in the network stack. A distribution may use firewalld, UFW, or another tool to manage the ruleset. Identify the manager before editing so two configuration sources do not compete.

## A ruleset contains tables, chains, and rules

A **table** groups chains. A **base chain** attaches to a hook and priority to receive packets at a point in the network stack. A **regular chain** has no hook of its own; another rule jumps to it to reuse a group of processing steps. A rule matches packet properties and returns a verdict such as `accept`, `drop`, `reject`, `jump`, or `goto`.

| Hook | What is the packet doing? |
| --- | --- |
| `prerouting` | It has entered the host/router but has not gone through route lookup; commonly used for DNAT. |
| `input` | It has been identified as traffic for the local host. |
| `forward` | It is passing through a host that routes packets. |
| `output` | It was created by the local host. |
| `postrouting` | It is about to leave the host/router; commonly used for SNAT/masquerade. |

`input`, `forward`, and `output` are commonly filter chains. DNAT/SNAT use NAT chains at the appropriate hooks. When DNAT changes the destination, route lookup uses the new destination; the packet may therefore go through `forward` instead of `input`.

Several base chains may attach to the same hook. Priority sets their order; `accept` in one base chain does not stop a later base chain from dropping the packet, while `drop` ends processing. When reading a configuration, find every chain on the hook instead of stopping at the first rule containing `accept`.

## Follow a packet through the three main paths

- **Input:** traffic to a service running on the firewall, such as SSH to a router.
- **Output:** traffic created by the firewall itself, such as its own DNS query.
- **Forward:** traffic routed between a LAN and WAN or between two network namespaces/interfaces.

These paths are not interchangeable. Allowing TCP port 443 in `input` opens a service on the router; it does not automatically allow the LAN to reach the Internet. A `forward` rule does not open a service on the router itself.

## Stateful policy uses conntrack

Conntrack associates packets with flows and provides nftables with the labels `new`, `established`, `related`, and `invalid`. A common policy drops invalid state, allows reply packets for tracked flows, and selectively allows required new flows. These states do not authenticate the application or its contents.

`related` may include an ICMP error related to a flow, or a secondary flow predicted by a protocol helper. Helpers extend how conntrack interprets traffic; configure them only when needed, limit them to the expected protocol/service, and inspect the traffic they permit. Do not treat `related` as a reason to open every auxiliary service.

ICMP/ICMPv6 is part of IP operation: path errors, oversized packets, and Neighbor Discovery need to be handled according to message type and the host/router's role. Dropping all ICMP can break Path MTU Discovery or IPv6 connectivity. Select required types and interfaces for the policy instead of applying a blanket rule to every network.

## Example: host policy and IPv4 NAT for a LAN

This is a framework showing how to separate packets for the host, packets routed through it, and source NAT. Replace interfaces, subnet, management ports, and ICMP types for the actual network. It is not a configuration to apply unchanged to every machine.

```nft
table inet filter {
  chain input {
    type filter hook input priority filter; policy drop;
    iifname "lo" accept
    ct state invalid drop
    ct state established,related accept
    ip protocol icmp accept
    meta l4proto ipv6-icmp accept
    ip saddr 192.0.2.0/24 tcp dport 22 ct state new accept
  }

  chain forward {
    type filter hook forward priority filter; policy drop;
    ct state invalid drop
    ct state established,related accept
    iifname "lan0" oifname "wan0" ip saddr 10.20.0.0/24 ct state new accept
  }

  chain output {
    type filter hook output priority filter; policy accept;
  }
}

table ip nat {
  chain postrouting {
    type nat hook postrouting priority srcnat; policy accept;
    ip saddr 10.20.0.0/24 oifname "wan0" masquerade
  }
}
```

The `inet filter` table shares a family for IPv4/IPv6 rules; a rule can still specify a family with `ip` or `ip6`. The `ip nat` table here translates IPv4 only. The `forward` chain decides whether LAN traffic can pass through the router; `postrouting` creates a source mapping when LAN traffic leaves `wan0`. To publish an internal service, add DNAT in `prerouting` **and** a `forward` rule limited to the intended destination, protocol, and port. NAT does not replace filtering.

## NAT changes headers and keeps a mapping for a flow

With source NAT, a router changes the source address (and sometimes source port) before a packet leaves the network; with destination NAT, it changes the destination before route lookup. The first packet creates a conntrack mapping, and later packets and replies are translated according to it. The router does not open a separate application connection on the client's behalf: NAT rewrites IP/transport headers; it is not an application proxy.

NAT is not the same as a firewall. An RFC 1918 address is not publicly routed on the Internet, but it can still be routed inside a private network. Protecting hosts or limiting LAN-to-WAN traffic requires an explicit filtering policy. IPv6 commonly routes globally scoped prefixes and uses a firewall to control traffic; do not assume NAT is a prerequisite for IPv6 security. If an uplink changes, an existing conntrack mapping may no longer have a valid return path.

The example allows ICMP broadly to make the protocol's place in the policy clear; an actual deployment should select ICMP/ICMPv6 types and interfaces based on forwarding, PMTU, diagnostics, Neighbor Discovery, and Router Advertisement needs. A drop policy also needs rules for DHCP, DNS, management, and services the host actually uses.

## Check, load, and trace

```sh
nft list ruleset -a
nft -c -f /etc/nftables.conf
nft -f /etc/nftables.conf
```

`nft list ruleset -a` shows the loaded configuration and rule handles. `nft -c -f` checks a file without applying it; `nft -f` loads the file. On a remote host, verify management access, prepare a timed rollback or out-of-band console before loading a default-drop policy. After changing it, try a new connection from each zone and confirm the expected counters increase.

To find why a packet was dropped, enable `meta nftrace set 1` for narrowly matched traffic and run `nft monitor trace`. Combine tracing with `conntrack -L`/`conntrack -E`, packet captures, and counters. Disable the trace rule after finding the issue; tracing all traffic can produce excessive output.

## Common design mistakes

- Inspecting only `input` when the traffic uses `forward`.
- Assuming `accept` in one chain guarantees that every base chain accepts the packet.
- Adding NAT but forgetting the firewall rule that permits forwarding.
- Allowing IPv4 while overlooking IPv6, or vice versa.
- Dropping ICMP/ICMPv6 needed for PMTU, diagnostics, or neighbor discovery.
- Changing the firewall over SSH without validating the ruleset and preparing rollback.
- Editing through a distribution frontend and the lower-level ruleset at the same time, causing policy to be overwritten or hard to trace.

## Summary

- Tables group rules; base chains attach to hooks/priorities; verdicts decide whether packets continue or stop.
- `input`, `output`, and `forward` answer different questions based on a packet's destination.
- Filter policy uses conntrack state; NAT chains create mappings but do not allow traffic by themselves.
- `nft -c -f` validates before loading; remote changes need management access and rollback.
- Inspect rule counters, conntrack, and traces for the actual flow; handle ICMP/IPv6 deliberately.

## Check your understanding

**A LAN client can reach the Internet, but the rules only cover `input`. Which hook handles its packet?** `forward`, because the router routes the packet through itself rather than being its destination.

**Does masquerade automatically allow LAN-to-WAN traffic?** No. NAT creates a mapping; the filter chain must still allow forwarding.

**If one base chain returns `accept`, must the packet pass the firewall?** Not necessarily. Another base chain on the same hook with a later priority can still drop it.

**Why not block all ICMPv6 for simplicity?** Some ICMPv6 is needed for Neighbor Discovery and error/Packet Too Big information; filter by type and policy instead of blocking everything.

## Read next

Read [Firewalls, NAT, and connection tracking](/en/notes/network/firewalls-nat-conntrack/) for mappings and NAT traversal, and [Conntrack, NAT state, and firewall timeouts](/en/notes/network/conntrack-nat-state-timeouts/) to diagnose the state table.

## Technical references

- [nftables manual](https://netfilter.org/projects/nftables/manpage.html)
- [Linux kernel: Netfilter conntrack sysctl](https://docs.kernel.org/networking/nf_conntrack-sysctl.html)
- [RFC 1918: Address Allocation for Private Internets](https://www.rfc-editor.org/rfc/rfc1918.html)
