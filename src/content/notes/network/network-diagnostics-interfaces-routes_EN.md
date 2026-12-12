---
title: "Diagnosing Interfaces and Routes on Linux"
category: "Network"
tags: ["network", "linux", "routing", "diagnostics"]
description: "Trace interfaces, addresses, routes, and neighbors to find where connectivity breaks before capturing packets."
updated: 2026-10-28
translationKey: "network/network-diagnostics-interfaces-routes"
---

When a connection does not work, trace the path from the source machine: is the interface linked, are the address and prefix correct, which next hop does the route select, and did neighbor resolution work? Only then move on to transport and the application. This avoids labeling every problem “DNS” or “firewall.”

## Interfaces and addresses

`ip link` shows interfaces, state, and MTU; `ip addr` shows addresses and prefixes; `ip -s link` reports RX/TX counters. `UP` means the interface is administratively enabled; it does not by itself prove that carrier is present or that the link is ready to pass packets. Depending on the interface type, check the cable/switch, Wi-Fi association, VLAN, bridge, or parent interface below it. Error/drop counters are cumulative; comparing two readings around the failure is more useful than interpreting one number, and the exact meaning depends on the driver/interface.

An address may come from manual configuration, DHCP, or IPv6 autoconfiguration. Check the prefix, duplicate addresses, and selected source address. For IPv6, `tentative` means Duplicate Address Detection has not finished; `dadfailed` means duplicate detection failed; `deprecated` may remain valid but is no longer preferred for new connections. On a machine with multiple interfaces or addresses, the selected source address may not be the one expected.

## Routes and next hops

`ip route` shows IPv4 routes; `ip -6 route` shows IPv6 routes. When policy routing is configured, the kernel checks rules by priority to select a table or action; within the table being queried, the matching route with the longest prefix usually wins, and route metrics help choose among equivalent routes. A specific route in another table does not automatically override the rule that selected this table. Inspect `ip rule` and `ip route show table all`; use `ip route get 203.0.113.7` to ask for the actual lookup result for that destination instead of guessing from the route list. If a rule depends on source, mark, interface, or VRF, include the same condition in `ip route get`. ([ip-rule(8)](https://man7.org/linux/man-pages/man8/ip-rule.8.html), [ip-route(8)](https://man7.org/linux/man-pages/man8/ip-route.8.html)).

If the destination is on the same subnet, the machine usually resolves the destination's link-layer address. If it is on another network, it resolves the gateway/next hop's MAC, not the final server's MAC. `ip neigh` shows the ARP/NDP cache associated with an interface. `REACHABLE` was recently confirmed; `STALE` is still usable but needs revalidation when used, so it is not itself an error; `INCOMPLETE` is being resolved; `FAILED` means neighbor probes did not succeed. `DELAY` and `PROBE` are stages of checking the neighbor again. If the route reports `via 192.0.2.1 dev enp1s0`, inspect that exact neighbor with `ip neigh show to 192.0.2.1 dev enp1s0`.

```sh
ip -s link show dev enp1s0
ip rule show
ip route show table all
ip route get 203.0.113.7
ip neigh show to 192.0.2.1 dev enp1s0
```

`ip route get` shows the kernel's local route choice for the lookup inputs; it does not prove that packets reach the destination. If the route is correct but the gateway neighbor is `FAILED`, investigate the link/VLAN/gateway before changing DNS or the application port.

## Continue up the layers

After confirming the route, use `ping` carefully: ICMP may be blocked even when a service works. `tracepath` or `traceroute` suggests the path; `ss -tuna` shows sockets; `curl -v` or `nc` tests an endpoint; `tcpdump` inspects packets at an interface. Comparing captures at both ends helps identify whether traffic was lost in transit or at a host.

Keep the commands, interface, timestamp, and results. Network configuration may be managed by NetworkManager, systemd-networkd, netplan, or another tool; identify the source of configuration so a runtime edit is not overwritten.

## Check your understanding

**Why is `ip route show` not enough to know where a packet will go?** Policy rules, source address, mark, VRF, or incoming interface can make the lookup use another table; `ip route get` checks the decision with specified conditions.

**Does a failed ping prove the host is down?** No; ICMP may be filtered.

**Does an off-subnet destination require ARP for the final server's MAC?** Usually the machine only needs the next-hop gateway's MAC on the local link.

## Further reading

Once the interface and route are correct, packet capture helps inspect handshakes, retransmissions, and transport errors.

## References

- Linux man-pages/iproute2: [`ip-link(8)`](https://man7.org/linux/man-pages/man8/ip-link.8.html), [`ip-address(8)`](https://man7.org/linux/man-pages/man8/ip-address.8.html), [`ip-route(8)`](https://man7.org/linux/man-pages/man8/ip-route.8.html), [`ip-rule(8)`](https://man7.org/linux/man-pages/man8/ip-rule.8.html), [`ip-neighbour(8)`](https://man7.org/linux/man-pages/man8/ip-neighbour.8.html)
