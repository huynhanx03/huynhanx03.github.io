---
title: "IPv6 SLAAC, DHCPv6, and address lifetimes"
category: "Network"
tags: ["network", "ipv6", "dhcp"]
description: "Distinguish RAs, SLAAC, DHCPv6, DNS, and Prefix Delegation as a host joins a network."
updated: 2026-10-29
translationKey: "network/dhcpv6-slaac-and-address-lifecycle"
---

An IPv6 host that has just joined a link does not have to wait for DHCPv6 before communicating. Its interface can create a link-local address; then a router advertises information through **Router Advertisements (RAs)**. From these messages, the host can learn a default router, which prefixes are usable on the link, how to create addresses, and where to find DNS. DHCPv6 provides another way to manage addresses and prefixes and to supply other network parameters.

To see why these mechanisms do not replace one another, suppose a router advertises prefix `2001:db8:42::/64` on a LAN. We will follow the host as it creates an address, checks for duplicates, chooses a router, and may also receive DHCPv6 configuration.

## RAs, SLAAC, and DHCPv6 answer different questions

| Mechanism | Main information or action | What it does not do by itself |
| --- | --- | --- |
| **RA / Neighbor Discovery** | Default router, prefix, lifetime, MTU, and some link parameters. | Does not ensure that every host is authorized to access the network. |
| **SLAAC** | The host creates an address from a prefix with its A (Autonomous) flag set. | Does not provide a default router; the router is learned from an RA. |
| **Stateful DHCPv6** | The server keeps bindings and assigns an address through IA_NA, or a prefix through IA_PD. | Does not replace RAs for advertising a default router. |
| **Stateless DHCPv6** | The host requests other parameters without requiring the server to manage its SLAAC address. | Is not the only possible source of DNS configuration. |
| **DNS options in RAs** | An RA may advertise DNS resolvers (RDNSS) and a search list (DNSSL). | Does not register the host name in DNS; that is a separate update process. |

RA flags exist at two levels. The **M** (Managed) flag indicates that addresses are available through DHCPv6; the **O** (Other) flag indicates that DHCPv6 has other configuration parameters. Under the Neighbor Discovery specification, O is redundant when M is set because DHCPv6 will return the available configuration parameters. A device can still combine information from RAs, DHCPv6, and local policy.

In a Prefix Information Option, **A** allows a prefix to be used by SLAAC; **L** says the prefix can be used to determine whether a destination is on the same link. A and L are independent. In particular, when L is off, a host must **not** conclude that all addresses in the prefix are off-link.

## The host creates a SLAAC address and checks for duplicates

When it receives prefix `2001:db8:42::/64` with A set, the host combines the prefix with an interface identifier (IID) to form an address. An IID can be stable within a subnet without directly exposing the MAC address; a host may also create temporary addresses to reduce tracking through one long-lived address. The exact address-generation method depends on operating-system configuration and policy.

Before assigning a new unicast address to an interface, the host normally performs **Duplicate Address Detection (DAD)**, whether the address came from SLAAC or DHCPv6:

1. The address is in **tentative** state; the host does not yet use it for ordinary communication.
2. The host sends a Neighbor Solicitation for the target address from the unspecified source address `::` to the target's solicited-node multicast address.
3. If another device is detected using the same address, the candidate is treated as a duplicate and is not used. For a DHCPv6-assigned address, the client can send `DECLINE` to report the conflict to the server.
4. If the check ends without detecting a conflict, the address becomes usable.

DAD checks for duplicates on the link; it does not authenticate a device or prevent forged RAs. If an interface moves to a different link, the address and router information may need to be confirmed again on the new link.

## Preferred and valid lifetimes are different deadlines

An IPv6 address has two lifetimes:

- **Preferred lifetime:** when it expires, the address becomes *deprecated*. A host should prefer another suitable preferred address for a new connection, but may keep using the deprecated address for an active connection to avoid disruption.
- **Valid lifetime:** when it expires, the address becomes invalid and must no longer be used as a source or destination on the interface.

For example, an old prefix is deprecated at 14:00 but remains valid until 14:30. A TCP connection using the old address may continue during that interval; a new connection will normally choose an address from the new prefix if a suitable one exists. After the valid lifetime expires, the old address is no longer usable.

## Stateful and stateless DHCPv6

DHCPv6 has its own message format and does not use DHCPv4's BOOTP message. For stateful address assignment, a client sends SOLICIT from UDP port 546 to multicast `ff02::1:2` on server port 547; a server may answer with ADVERTISE, after which the client sends REQUEST and receives REPLY. If both endpoints support Rapid Commit, the exchange can be shortened to SOLICIT/REPLY. A stateless client commonly sends INFORMATION-REQUEST with an Option Request for parameters such as DNS, then receives REPLY. RFC 9915 has obsoleted the Server Unicast option and UseMulticast status code; clients no longer rely on the old server option to send transaction messages directly via unicast. A client uses a **DUID** as its identifier; an **IAID** distinguishes Identity Associations tied to an interface or configuration type. These IDs support binding management; they are not authentication credentials.

- **IA_NA** groups non-temporary addresses managed by DHCPv6, with lifetimes and the IA's T1/T2.
- **IA_PD** requests a prefix delegated to a router, rather than one host address.

One part of the older model needs an update: RFC 8415 defined **IA_TA** for assigning temporary addresses, but RFC 9915 has obsoleted IA_TA in current DHCPv6. Short-lived privacy addresses are normally created by the host through SLAAC (RFC 8981). If an application truly needs a short DHCPv6 lease, RFC 9915 describes requesting a separate IA_NA binding and sending `RELEASE` when it is no longer needed; that is lease lifecycle, not a privacy mechanism.

### Follow a lease through T1, T2, and a network change

T1 and T2 are not lease-expiration times. They are two points at which a client tries to renew through different server scopes; an address or prefix remains usable until its **valid lifetime** expires.

| Time | Message | To whom does the client send it? | Purpose |
| --- | --- | --- | --- |
| Before or at **T1** | `RENEW` | The server that most recently assigned the binding; the message includes a `Server Identifier`. | Extend lifetimes and possibly obtain a new address or prefix. |
| Between T1 and **T2**, if no reply arrives | Retransmit `RENEW` according to the retransmission rules. | Still that server. | Continue trying to renew the existing binding. |
| At **T2**, if that server still has not replied | `REBIND` | Any available DHCPv6 server; the message omits `Server Identifier`. | Let another server continue the binding or assign a lease. |
| When every lease reaches the end of its **valid lifetime** | Stop using the old addresses/prefixes, then discover a server and request new configuration. | A server found through discovery/relay. | Do not keep using an expired address just because no reply arrived. |

For example, suppose an IA has T1 at minute 4, T2 at minute 7, and a valid lifetime ending at minute 10. The client starts `RENEW` at minute 4. If the server holding the binding becomes unreachable, the client keeps its current address while it remains valid, retries `RENEW`, and then switches to `REBIND` at minute 7 to ask another server. If no lease is renewed by minute 10, the old address must stop being used. These numbers only illustrate the order; the server supplies actual values for each IA, and a client must handle IAs with different timers.

Three other exchanges are easy to confuse with renewal:

- **`CONFIRM`** lets a client with DHCPv6-assigned addresses check whether those addresses remain valid on a new link after network information changes. It does not confirm a delegated prefix. If every address receives `NotOnLink`, the client returns to server discovery; if no reply arrives before the exchange ends, the RFC recommends continuing with the previous configuration and its last-known lifetimes.
- **`DECLINE`** tells the server that an assigned address appears to be in use by another node, for example after duplicate detection. It applies to addresses, not an IA_PD. The declined address must no longer be used.
- **`RELEASE`** voluntarily gives up a lease. The client must stop using an address before sending the message; if it releases a prefix already advertised to downstream LANs, the router withdraws it with an RA that sets preferred and valid lifetimes to zero. If the reply is lost, the client cannot know whether the server received the release; the server can still reclaim the binding when its valid lifetime expires.

A server can also send **`RECONFIGURE`** if the client has agreed to accept it. This is a signal for the client to start the appropriate `RENEW`, `REBIND`, or `INFORMATION-REQUEST` exchange; it is not itself an address-assignment message and does not replace whatever authentication is configured.

### When a server needs to know about a host-generated address

In an enterprise network, DHCP is often a place to look up address logs during troubleshooting. But when a host creates an address through SLAAC or static configuration, the server did not assign it and may not know that binding. RFC 9686 adds an **address registration** mechanism, not an address-allocation mechanism:

1. The client asks whether the server supports `OPTION_ADDR_REG_ENABLE` (option 148) during ordinary DHCPv6 exchanges and proceeds only if the server confirms support.
2. After creating a valid global address, the client sends `ADDR-REG-INFORM` (message type 36) from the address being registered and includes that address in an IA Address option. It sends a separate message for each address.
3. The server checks that the address is appropriate for the link or a delegated prefix, may record it with the client's DUID for operations, and returns `ADDR-REG-REPLY` (message type 37) to acknowledge receipt.

Registration does not assign an address, prove that the device is trustworthy, or make the reply evidence that the address was authenticated or authorized. The client does not register an address that DHCPv6 itself assigned. Treat this as an inventory/troubleshooting signal on a network that explicitly supports it, not as a security boundary.

A network can use SLAAC for host addresses and stateless DHCPv6 for DNS. Another network can assign stateful DHCPv6 addresses while still using RAs to advertise its router. When reading a packet capture, examine RAs and DHCPv6 together instead of drawing a conclusion from the M/O flags alone.

## Prefix Delegation gives a prefix to a customer router

Suppose an ISP delegates `2001:db8:1200:ab00::/56` to a home router through IA_PD. The router can divide that block into `/64` networks, for example `2001:db8:1200:ab01::/64` for the LAN and `2001:db8:1200:ab02::/64` for guest Wi-Fi. On each LAN, the router advertises its own prefix through an RA; downstream hosts can use SLAAC.

The router receives a prefix to manage the networks behind it. It should not advertise lifetimes for child addresses or prefixes that exceed the remaining lifetime of the delegated prefix. When the ISP withdraws or changes the prefix, the router updates its RAs and hosts gradually move away from old addresses according to their preferred and valid lifetimes.

## DNS and the default route

DNS addresses can come from RDNSS/DNSSL options in an RA or from DHCPv6 options. Some networks provide DNS through both channels; a client combines or prioritizes them according to its own policy. DHCPv6 does not normally provide the default router: a host learns the router from an RA and tracks the Router Lifetime and Neighbor Discovery state.

That is why “the host has an IPv6 address” does not prove it has Internet connectivity. It may lack a default route, have an unreachable next hop, use the wrong DNS resolver, or have ICMPv6 blocked even though Path MTU Discovery needs it. Blocking all ICMPv6 commonly breaks basic IPv6 functions.

## DHCP can also help discover specialized services

Some options covered by the book do not assign an address or default route; they only help a client find a service that an application or operator may use:

| Use case | DHCP may provide | What DHCP does not do by itself |
| --- | --- | --- |
| **Civic/geospatial location** | A civic/administrative address, or latitude/longitude/altitude with resolution or uncertainty. | It does not measure the device's location. The data depends on network configuration and may describe a jack, a nearby network element, or another location. |
| **LoST** | A domain name for the client to locate a Location-to-Service Translation server through DNS. | It does not turn a location into a service URL; the client uses the LoST protocol for that mapping. |
| **MoS / ANDSF** | An IP address or domain name for services that assist network discovery and handover decisions in some mobile systems. | It is not part of required SLAAC, DHCPv6 address assignment, or ordinary Internet configuration. |

These are specialized, deployment-dependent options. Location data is sensitive, and a rogue DHCP response could direct a client to a rogue service server; use them only where the network and application have appropriate trust, protection, and data-handling policies.

## Risks and inspection

A forged RA can cause a host to choose a wrong router or prefix; a rogue DHCPv6 server can supply unwanted parameters. Protections are commonly placed in the access network: allow RAs only from trusted router ports, constrain DHCPv6 service to the intended VLAN, and verify switch configuration. RA Guard is not end-to-end cryptographic authentication and must account for how the network handles IPv6 extension headers.

On Linux, compare `ip -6 addr`, `ip -6 route`, `ip -6 neigh`, `resolvectl status`, and an ICMPv6/DHCPv6 packet capture. Read them in order: address and state → route/default router → next-hop neighbor → resolver → lifetime. `rdisc6` is available only if the corresponding utility is installed.

## Check your understanding

**An RA advertises a prefix with A=1 and L=0. Can the host use the prefix to create an address, and must it conclude that destinations are off-link?** It can use the prefix for SLAAC; it must not infer that a destination in that prefix is necessarily off-link. A controls SLAAC, while L controls on-link information.

**A host receives a stateful DHCPv6 address but has no default route. Does that prove the DHCPv6 server is misconfigured?** No. The default router normally comes from an RA; inspect the RA and route table.

**An address becomes deprecated at 14:00 and remains valid until 14:30. Must an active connection stop immediately?** Not necessarily. The address remains valid and may continue serving an existing connection; a new connection should use a suitable preferred address if one is available.

**T1 has arrived, but the lease server is not responding. Must the client drop its address immediately?** No. It tries `RENEW` with that server, can `REBIND` with another server after T2, and must stop using the lease only when its valid lifetime expires or a server confirms that it is no longer valid.

**A client moved to another VLAN and sends `CONFIRM` for its old delegated prefix.** `CONFIRM` checks assigned addresses on a link; it does not confirm prefix delegation. A delegated prefix is handled through IA_PD exchanges such as Renew and Rebind.

**A SLAAC address appears in DHCP logs. Does that mean the DHCP server assigned it?** No. It may have been reported through the RFC 9686 address-registration mechanism; that message lets the server record an address but does not assign it or authenticate the client.

**DHCP returns a domain name for a LoST server. Has DHCP routed an emergency call?** No. DHCP only helps discover the server; the application still sends a location/service query through LoST and follows the emergency system's procedures.

## Standards references

[RFC 9915: current DHCPv6, obsoleting RFC 8415](https://www.rfc-editor.org/rfc/rfc9915.html), [RFC 9686: registering self-generated IPv6 addresses](https://www.rfc-editor.org/rfc/rfc9686.html), [RFC 4861: Neighbor Discovery and RAs](https://www.rfc-editor.org/rfc/rfc4861.html), [RFC 4862: SLAAC and DAD](https://www.rfc-editor.org/rfc/rfc4862.html), [RFC 8106: DNS options in RAs](https://www.rfc-editor.org/rfc/rfc8106.html), [RFC 7217: stable, opaque IIDs](https://www.rfc-editor.org/rfc/rfc7217.html), [RFC 8981: temporary SLAAC addresses](https://www.rfc-editor.org/rfc/rfc8981.html), [RFC 4776: civic location](https://www.rfc-editor.org/rfc/rfc4776.html), [RFC 6225: coordinate location](https://www.rfc-editor.org/rfc/rfc6225.html), [RFC 5223: LoST discovery](https://www.rfc-editor.org/rfc/rfc5223.html), [RFC 5678: Mobility Services discovery](https://www.rfc-editor.org/rfc/rfc5678.html), and [RFC 6153: ANDSF discovery](https://www.rfc-editor.org/rfc/rfc6153.html).

## Read next

Once a host has an address and route, ICMPv6 helps inspect the next hop, report errors, and support Path MTU Discovery.
