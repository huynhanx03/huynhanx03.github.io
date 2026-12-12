---
title: "Network Interfaces and Configuration on Linux"
category: "Network"
tags: ["linux", "network", "interface", "networkmanager"]
description: "Explore links, addresses, and routes; distinguish temporary from persistent configuration; and understand NetworkManager and systemd-networkd."
updated: 2026-10-28
translationKey: "network/linux-network-interfaces-and-config"
---

Networking is split into layers so each layer answers a different question. An application creates data; TCP or UDP uses ports to deliver it to the right socket; IP chooses a destination address and path; Ethernet or Wi-Fi wraps an IP packet in a frame for the next link. A MAC address matters only on that link. When a router forwards a packet, it removes the old frame and creates a new one for the next link; the IP packet continues across routers.

The kernel represents network cards and logical interfaces; a userspace manager configures addresses, routes, DNS, and link state. The `ip` command reads or changes the kernel's current state, while NetworkManager or systemd-networkd may restore persistent configuration at boot or when a link changes.

## Link, address, route

```sh
ip link
ip addr
ip route
ip -6 route
```

`ip link` shows device and link state; `ip addr` displays addresses and prefixes; `ip route` displays the routing table. A link being up does not guarantee that DHCP, a gateway, DNS, or a remote service is working.

## IP addresses, prefixes, and subnets

An IP address identifies an interface at the network layer. A machine with multiple interfaces or subnets can have several addresses. In `10.23.2.4/24`, `/24` says that the first 24 bits are the prefix for subnet `10.23.2.0/24`; the remaining bits identify an address inside it. CIDR writes the prefix length instead of a full subnet mask such as `255.255.255.0`.

IPv4 has 32 bits. The ranges `10.0.0.0/8`, `172.16.0.0/12`, and `192.168.0.0/16` are reserved for private networks, so Internet routers do not route them as public addresses. IPv6 has 128 bits, written in hexadecimal; leading zeroes in groups can be omitted and one run of zero groups can be compressed with `::`. An IPv6 interface commonly has a link-local address for communication on its link and may also have a global address for wider routing. `/64` is common on LANs, but it is not a rule for every network type.

`127.0.0.1` and `::1` are loopback addresses: packets return to the same machine instead of leaving a network card. IPv4 reserves all of `127.0.0.0/8` for loopback. A service bound only to loopback cannot be reached by another machine through the host's LAN address.

## Routes and the default gateway

The routing table tells the kernel which subnet a packet is for, which interface to use, and, when needed, which next hop to send it to. `ip route show` commonly shows connected routes for directly attached subnets and a `default via ...` route for destinations without a more specific match. The gateway must be reachable over an existing link. For IPv6, a default route commonly points to the router's link-local address.

The kernel chooses the matching route with the longest destination prefix; among otherwise equivalent candidates in the selected table, a lower metric is generally preferred. Line order in `ip route` does not determine the choice. `ip route get 1.1.1.1 from 10.23.2.4` asks which path the kernel will use for a particular source. `ip rule` can select another routing table first; see [Policy Routing and Multiple Uplinks](../linux-policy-routing-and-multiple-uplinks/).

## Neighbor resolution: from a next-hop IP to a MAC

IP routes to a host or router; an Ethernet frame needs the MAC address of the receiver on the local link. For IPv4, ARP asks which device owns an IP address. For IPv6, Neighbor Discovery uses ICMPv6 Neighbor Solicitation and Advertisement. If the destination is on another subnet, the host looks up the gateway's MAC, not the remote server's.

`ip neigh` displays the neighbor cache and states such as `REACHABLE` or `STALE`. `STALE` usually means the entry should be confirmed again, not that the connection is necessarily broken. Use `ip neigh` in current workflows to inspect both address families.

## DHCP, IPv6, and dual stack

DHCPv4 provides a time-limited lease, commonly including an IP address, prefix, gateway, and DNS servers. The client renews the lease; its address may change when the network or lease changes. A DHCP client runs in userspace through the network manager. Usually only one authoritative DHCP server should serve a subnet, or clients may receive conflicting settings.

IPv6 can configure itself with SLAAC: a host creates a link-local address, checks for duplicates on the link, and then listens for a Router Advertisement containing a prefix and route information. DHCPv6 may still provide addresses or other settings, depending on the network. IPv4 and IPv6 can run together on one interface; this is called dual stack, and an application or resolver selects an address family. Inspect `ip -6 address`, `ip -6 route`, and `ip -6 neigh` separately so an issue affecting only one family is visible.

## Wi-Fi and physical link state

Wi-Fi uses an SSID to identify a network, and an access point commonly bridges it to a wired LAN. Security needs both authentication and encryption; WEP is not secure, while current networks commonly use WPA2 or WPA3. NetworkManager usually coordinates scanning, credentials, WPA supplicant, and IP configuration. `iw dev IFACE link` shows the current association; `iw dev IFACE scan` lists nearby networks when permissions and device state allow it. For Ethernet, `ethtool IFACE` can inspect link speed and physical capabilities.

`UP` is the interface's administrative state; `LOWER_UP` commonly indicates that the link layer reports carrier. Neither proves that the router, DNS, or destination service is working.

## Choose a configuration manager

NetworkManager manages connection profiles, Wi-Fi, VPNs, and dynamic link changes; `nmcli device status`, `nmcli connection show`, and `nmcli device wifi list` show devices, profiles, and available networks. systemd-networkd suits declarative link configuration, often on servers; `networkctl status IFACE` inspects a link, and `/etc/systemd/network/*.network` describes configuration. Netplan is a YAML configuration layer used on some Ubuntu systems; it generates configuration for NetworkManager or systemd-networkd instead of managing kernel state as a third daemon.

Choose the tool that owns the interface. It is fine to have several managers installed if they own different interfaces; letting two managers configure one interface can cause addresses, routes, or DNS settings to overwrite each other.

DNS may be managed by `systemd-resolved`, NetworkManager, or a resolver file. `/etc/resolv.conf` may be a symlink; manual edits may be overwritten by a manager. Use the appropriate tool to inspect per-link or VPN DNS.

Commands such as `ip address add` and `ip route add` usually change runtime state only. For example, a temporary address and gateway could be set with `ip address add 10.23.2.4/24 dev enp1s0` and `ip route add default via 10.23.2.1 dev enp1s0`. A network manager may replace them when a connection is reactivated; persistent settings belong in that manager's profile or files. Avoid commands that can disconnect a remote session unless you have a console or rollback path.

## Diagnose layer by layer

1. Do `ip link` and `ethtool` show the expected interface and carrier state?
2. Does `ip address show dev IFACE` show the right IPv4 and IPv6 address/prefix?
3. Which interface, source, and gateway does `ip route get DEST from SRC` select?
4. Does `ip neigh show dev IFACE` show a usable next-hop MAC?
5. Does `ping -4`/`ping -6` or a TCP test to the destination IP respond? Echo requests may be blocked.
6. Does the name resolve through the NSS and resolver path the application uses?
7. Is the port or service listening, and does the firewall permit its traffic?

Each step checks a different boundary: a successful IP ping does not prove DNS or the application port works; a failed ping does not prove TCP cannot connect. Record the interface, source/destination, and address family so measurements can be compared meaningfully.

## Summary

- The kernel holds interface, address, and route state; a manager stores persistent configuration.
- A link being up does not prove end-to-end connectivity.
- Runtime changes made with `ip` may disappear after reboot.
- DNS is often managed by a service; manual `resolv.conf` edits may be overwritten.
- Investigate from the link up through the application, one layer at a time.

## Check your understanding

**When sending a packet to a server on another subnet, does the host need the server's MAC or the router's?** The router's, because it is the next hop on the current link.

**Does `/24` mean the twenty-fourth line of the routing table?** No. It is the number of bits in the network prefix.

**Does having a default route guarantee that every destination is reachable?** No. The route only says where to send the packet; the next hop, forwarding, firewall, and remote network must also work.

**Does `ip link` reporting UP mean the server can reach the Internet?** No.

**Is a route added with `ip` always persistent?** No.

**Is `/etc/resolv.conf` always a regular file managed by the user?** No; a resolver manager may generate it.

## Read next

Network applications depend on socket and service lifecycles; see how a daemon listens and is managed by systemd.

## References

- [`ip-address(8)`](https://man7.org/linux/man-pages/man8/ip-address.8.html), [`ip-route(8)`](https://man7.org/linux/man-pages/man8/ip-route.8.html), [`ip-neighbour(8)`](https://man7.org/linux/man-pages/man8/ip-neighbour.8.html), [`ip-rule(8)`](https://man7.org/linux/man-pages/man8/ip-rule.8.html)
- [NetworkManager `nmcli`](https://networkmanager.dev/docs/api/latest/nmcli.html), [Netplan documentation](https://netplan.readthedocs.io/en/latest/), and [systemd.network](https://www.freedesktop.org/software/systemd/man/latest/systemd.network.html)
- [RFC 2131: DHCP](https://www.rfc-editor.org/rfc/rfc2131.html), [RFC 4861: IPv6 Neighbor Discovery](https://www.rfc-editor.org/rfc/rfc4861.html), [RFC 4862: IPv6 Stateless Address Autoconfiguration](https://www.rfc-editor.org/rfc/rfc4862.html), and [RFC 1918: private IPv4 addresses](https://www.rfc-editor.org/rfc/rfc1918.html)
