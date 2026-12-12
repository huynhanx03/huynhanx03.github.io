---
title: "Policy Routing and Multiple Uplinks on Linux"
category: "Network"
tags: ["network", "linux", "routing"]
description: "Understand how the RPDB selects a routing table, use source and mark-based rules, and diagnose asymmetric paths on multi-uplink hosts."
updated: 2026-10-29
translationKey: "network/linux-policy-routing-and-multiple-uplinks"
---

A machine with one Internet path usually relies on the main routing table: packets are selected primarily by destination address. A machine with a VPN, multiple NICs, two ISPs, or several network namespaces may need rules such as “traffic with this source uses ISP A” or “this marked flow uses the VPN.” Linux separates two decisions: the **routing policy database (RPDB)** chooses which table to consult; a route in that table chooses the next hop.

## From a rule to a next hop

`ip rule` lists the RPDB. Rules are considered in increasing numeric priority, so a smaller number runs first. A rule can match a source, destination, incoming interface, TOS, or firewall mark and request a table lookup. The built-in rules commonly consult `local`, `main`, and then `default`; custom rules can be inserted before or between them.

After a rule selects a table, the kernel looks for a matching route in that table. The route with the longest matching destination prefix wins; among routes with an equal match, the lower metric is generally preferred. If the selected table has no matching route and the rule allows processing to continue, the RPDB may consider a later rule. Therefore, the “lowest metric” is not compared across every table at once.

A table can also state whether lookup should continue or stop. A `throw` route treats its prefix as if no route were found in the current table, so the RPDB checks a later rule. By contrast, `unreachable`, `prohibit`, and `blackhole` are terminal results: report a network error, report a policy denial, or silently discard the packet. For example, if table 100 has a default route through WAN A and `throw 198.51.100.0/24`, while `main` has a default route through WAN B, destination `198.51.100.20` continues to `main`; destination `203.0.113.20` still uses WAN A. Replacing `throw` with `blackhole` does not create a fallback.

```sh
ip rule show
ip route show table main
ip route show table 100
ip route get 198.51.100.20 from 192.0.2.10
```

`ip route get` simulates a particular lookup. Add `mark`, `iif`, or `oif` to model other conditions when supported by the installed iproute2 version. The command shows what the kernel selects in its current state; it does not prove that the interface, gateway, or external network is working.

## Select paths by source or mark

**Source policy** is useful when a service replies from an address assigned to one uplink: replies with source `192.0.2.10` can be routed back through ISP A. **Mark policy** is useful when classifying by application, zone, tunnel, or firewall criteria instead of source address. A packet mark (`fwmark`/`meta mark`) is a value the kernel uses during lookup; a connection mark (`ct mark`) stores state for a flow in conntrack. If the classification must persist across packets, firewall rules commonly restore the connection mark to the packet mark before route lookup.

A shortened example of a separate route table for uplink A:

```sh
ip route add 192.0.2.0/24 dev wan-a src 192.0.2.10 table 100
ip route add default via 192.0.2.1 dev wan-a table 100
ip rule add priority 100 from 192.0.2.10/32 table 100
ip route get 198.51.100.20 from 192.0.2.10
```

These addresses are reserved for documentation; replace them and the interface with real values. The example changes runtime state and may disappear after reboot or be overwritten by a network manager. Persistent configuration belongs in the manager that owns the interface and firewall marks.

## Why can two uplinks fail?

Suppose a request leaves through ISP A, but the return route selects ISP B. A server, NAT device, or stateful firewall may see the flow on an unexpected path and discard it. This is an **asymmetric path**. TCP may appear to time out even though the SYN left the host; captures on both interfaces often reveal that each direction took a different path.

Two default routes do not automatically balance traffic by application. A metric can select a preferred route; ECMP chooses a next hop by hash rather than alternating paths for every packet. Current kernel documentation lists Layer 3 as the default hash policy: flows with the same source/destination IP pair may share a next hop even when their ports differ. Layer 4 hashing can be configured to include ports; the exact hash algorithm is not guaranteed to remain stable across kernel versions. Do not assume connections are evenly distributed or retain their paths after a kernel change. The return path, NAT, and uplink failure detection still need a separate design. With source NAT/masquerade, the public address and conntrack mapping must fit the selected uplink; changing paths mid-flow can lose the mapping for an existing connection.

## What does a Linux router need?

Policy routing only selects a path. To forward packets between interfaces, the appropriate forwarding setting (`net.ipv4.ip_forward` and/or `net.ipv6.conf.all.forwarding`) must be enabled **and** the flow must be allowed through the firewall's `forward` hook. NAT, if required, needs its own rule; it neither enables forwarding nor replaces firewall policy. See [Linux Firewalls: nftables, Chains, and Connection State](../linux-firewall-nftables/) to follow filtering, conntrack, and NAT.

For IPv6, enabling forwarding also makes Linux behave as a router: by default, an interface no longer accepts Router Advertisements (RAs). If an uplink must learn its default route or prefix from RAs, deliberately set `net.ipv6.conf.<interface>.accept_ra=2` on that interface, then confirm that the route and address appeared. A value of `accept_ra=1` accepts RAs only when forwarding is disabled; `2` overrides router behavior. Thus, forwarding may be enabled while `accept_ra` remains at its default behavior, causing the host to lose its IPv6 default route even though the link and gateway still work. Check forwarding, RA mode, and the default route with:

```sh
sysctl net.ipv6.conf.all.forwarding net.ipv6.conf.wan-a.accept_ra
ip -6 route show default
```

Replace `wan-a` with the actual interface. Also check the persistent configuration in the network manager that owns the interface; a kernel sysctl setting alone does not ensure the configuration survives a reboot.

For IPv4, reverse-path filtering (`rp_filter`) checks whether the reverse route to a source matches the receiving interface. Strict mode can discard valid packets in multi-homing or asymmetric routing; loose mode only requires the source to be reachable through some interface, but it is not an automatic choice for every host. One easy-to-miss detail with mark-based policy is that `src_valid_mark=0` by default excludes the `fwmark` from the reverse-path lookup. If the same mark controls both forward and return paths, setting it to `1` lets source validation use that mark; this is appropriate only when the mark is applied consistently by design. Inspect the effective values — the kernel uses the greater of `all` and the interface value — then decide based on the topology and source-spoofing requirements. Do not disable validation casually just to make one flow work.

```sh
sysctl net.ipv4.conf.all.rp_filter \
  net.ipv4.conf.wan-a.rp_filter \
  net.ipv4.conf.all.src_valid_mark \
  net.ipv4.conf.wan-a.src_valid_mark
```

Replace `wan-a` with the receiving interface. This command reads the settings; it does not change them.

## Diagnose one flow at a time

1. Record the source, destination, protocol/port, incoming interface, and expected mark; avoid reasoning from a vague “network is down” symptom.
2. Use `ip rule show` and `ip route show table all` to identify the first matching rule and the table it consults.
3. Run `ip route get DEST from SOURCE mark MARK` when the flow has a mark; compare the interface, gateway, and preferred source.
4. Check the gateway/neighbor, forwarding sysctls, uplink routes, and NetworkManager/systemd-networkd configuration.
5. Inspect nftables counters/traces and conntrack mappings; capture at the same time on LAN, WAN A, and WAN B to see where each packet goes.
6. Check `rp_filter` and the return path at the peer/router; test each uplink separately before enabling multi-path policy.

Keep the five-tuple — source/destination IP, source/destination port, and protocol — consistent when comparing a capture with conntrack. A new connection may be classified differently from an existing one; after changing policy, test a new flow so old state is not mistaken for a new failure.

## Summary

- The RPDB chooses a table by rule; a route lookup in that table chooses the next hop.
- Rule priority defines lookup order; longest prefix and then metric select a route in the table.
- Source policy and mark policy solve different classification problems.
- Multi-uplink systems need consistent return paths, stateful firewall policy, NAT, and failure detection.
- Routing, forwarding, firewall filtering, and NAT are related decisions, but they do not replace one another.

## Check your understanding

**Two tables each have a default route, and `main` has a lower metric. Does the kernel always choose `main`?** No. The RPDB may select another table earlier.

**Table 100 has a default route through WAN A and `throw 198.51.100.0/24`; `main` has a default through WAN B. Where do `198.51.100.20` and `203.0.113.20` go?** The first destination matches `throw`, so table 100 returns control to the RPDB and `main` selects WAN B. The second does not match `throw`, so table 100's default selects WAN A. If the first route were `blackhole`, the packet would be discarded instead of continuing.

**If a packet has a route through a WAN, will a router necessarily forward it?** No. Forwarding may be disabled or the firewall may drop it.

**After IPv6 forwarding is enabled, the uplink still has link but its default route disappears; what should you check?** Check `accept_ra` on the uplink. With forwarding enabled, Linux does not accept RAs by default; if the design needs a route learned from an upstream RA, `accept_ra=2` permits acceptance while the machine forwards packets. Persist the setting through the network manager so it remains after reboot.

**Why can a request through ISP A fail when its reply returns through ISP B?** NAT and firewall state are usually associated with a flow/path; the peer or router on the return path may not have the corresponding mapping or state.

**Are two TCP connections to the same destination IP but different ports guaranteed to use different ECMP next hops?** No. The default Layer 3 hash may treat them as the same IP pair; ports affect the hash only when Layer 4 policy is configured, and the kernel still does not guarantee even distribution across flows.

**A marked flow uses one uplink, but its reply is dropped by `rp_filter`. What should you inspect beyond the route table?** Check `rp_filter` and `src_valid_mark` for both `all` and the receiving interface. Reverse-path lookup ignores the mark by default; set `src_valid_mark=1` only when the policy applies the mark consistently in both directions and that choice fits the source-validation design.

## Read next

Read [Linux Firewalls: nftables, Chains, and Connection State](../linux-firewall-nftables/), then [Conntrack, NAT State, and Firewall Timeouts](/en/notes/network/conntrack-nat-state-timeouts/) to understand a flow's mappings and state.

## References

- iproute2: [`ip-rule(8)`](https://man7.org/linux/man-pages/man8/ip-rule.8.html), [`ip-route(8)`](https://man7.org/linux/man-pages/man8/ip-route.8.html)
- Linux kernel: [IP sysctl documentation](https://docs.kernel.org/networking/ip-sysctl.html)
- nftables: [manual](https://netfilter.org/projects/nftables/manpage.html) and [conntrack sysctl documentation](https://docs.kernel.org/networking/nf_conntrack-sysctl.html)
