---
title: "IP multicast and IGMP/MLD membership management"
category: "Network"
tags: ["network", "multicast", "igmp", "mld"]
description: "Track multicast membership and source filters on a LAN with IGMP/MLD, and understand queriers, snooping, and timeouts."
updated: 2026-10-29
sources:
  - title: "Internet Group Management Protocol, Version 3 (RFC 9776)"
    url: "https://www.rfc-editor.org/rfc/rfc9776.html"
  - title: "Multicast Listener Discovery Version 2 (RFC 9777)"
    url: "https://www.rfc-editor.org/rfc/rfc9777.html"
  - title: "Multicast Listener Discovery for IPv6 (RFC 2710)"
    url: "https://www.rfc-editor.org/rfc/rfc2710.html"
  - title: "Multicast Router Discovery (RFC 4286)"
    url: "https://www.rfc-editor.org/rfc/rfc4286.html"
  - title: "IGMP and MLD Snooping Switch Considerations (RFC 4541)"
    url: "https://www.rfc-editor.org/rfc/rfc4541.html"
  - title: "Lightweight IGMPv3 and MLDv2 (RFC 5790)"
    url: "https://www.rfc-editor.org/rfc/rfc5790.html"
  - title: "Deprecation of the IPv6 Router Alert Option for New Protocols (RFC 9805)"
    url: "https://www.rfc-editor.org/rfc/rfc9805.html"
translationKey: "network/multicast-membership-igmp-mld"
---

A multicast address identifies a **destination group**; it does not contain a list of receiving machines. An application registers interest in a group on an interface. The host updates membership and source filters, while routers and switches use that information to decide which branches need traffic. Membership mechanisms do not route multicast across networks by themselves.

## What do IGMP and MLD do?

IPv4 uses **IGMP**. IPv6 uses **MLD**, carried in ICMPv6. Both let hosts report membership on a link so a multicast router need not send every group out of every interface. A router keeps soft state: it queries periodically, refreshes state when it receives reports, and deletes state when it expires.

IGMPv1/2 and MLDv1 mainly express interest in a group. IGMPv3/MLDv2 add source filtering, needed for **Source-Specific Multicast (SSM)** and also able to express ASM modes. The current specifications are RFC 9776 for IGMPv3 and RFC 9777 for MLDv2; published in 2025, they clarify protocol behavior while retaining interoperability with earlier versions. A packet capture may therefore still show multiple versions in use.

## Recognizing messages in a packet capture

Membership protocols operate only on the directly attached link; TTL/Hop Limit 1 keeps these packets from being forwarded as ordinary traffic. Common identifiers are:

| Message | How to identify it | IP-layer constraint |
| --- | --- | --- |
| IGMPv3 Query | IPv4 protocol number 2, type 0x11 | TTL 1 and IPv4 Router Alert option |
| IGMPv3 Report | IPv4 protocol number 2, type 0x22 | TTL 1 and IPv4 Router Alert option |
| MLDv1 Query / Report / Done | ICMPv6 types 130 / 131 / 132 | Hop Limit 1, Router Alert in Hop-by-Hop Options; link-local source |
| MLDv2 Query | ICMPv6 type 130 | Hop Limit 1 and Router Alert in Hop-by-Hop Options |
| MLDv2 Report | ICMPv6 type 143 | Hop Limit 1 and Router Alert in Hop-by-Hop Options |

MLDv1 uses type `130` for Query, `131` for Report, and `132` for Done; all three use Code `0`. An MLDv1 Report/Done says that a group has listeners or that there are no longer listeners, but it does not list specific sources. MLDv2 uses type `143` for Report and adds source filtering. In a capture, types `131/132` indicate an MLDv1 exchange; Query type `130` appears in both versions, so check the message length to tell them apart.

MLDv2 uses a link-local source address; a Report may use the unspecified address if the interface has not yet acquired a valid link-local address. RFC 9805 prevents new protocols from introducing IPv6 Router Alert, but existing protocols such as MLD continue to use it. Do not turn that new-protocol rule into a reason to block current MLD packets.

### MLDv1 has one group field and no source list

The three MLDv1 messages share an exact 24-byte format: Type (8 bits), Code (8 bits), Checksum (16 bits), `Maximum Response Delay` (16 bits), `Reserved` (16 bits), and `Multicast Address` (128 bits). Code and Reserved are sent as `0`. `Maximum Response Delay` is meaningful only in a Query and is measured in milliseconds; Report/Done also send `0` in that field. MLDv1 uses a link-local source address, Hop Limit 1, and Router Alert in Hop-by-Hop Options so routers on the link can recognize the message:

| Message | Type | Meaning of `Multicast Address` |
| --- | ---: | --- |
| Query | `130` | `::` asks about all groups; a specific group address asks whether that group still has listeners. |
| Report | `131` | The group the host is listening to. |
| Done | `132` | The group the host has just left. |

Do not confuse the `Multicast Address` field inside MLD with the outer IPv6 Destination. A General Query is sent to `ff02::1` (all nodes on the link), while its payload `Multicast Address` is `::`. For a query about one group, both the payload field and IPv6 Destination identify that group. An MLDv1 Query is exactly 24 bytes; an MLDv2 Query is at least 28 bytes because it adds flags, a source count, and source fields. MLDv1 queries only by group; querying a group plus a source list requires MLDv2.

For example, a router sends a Query to `ff02::1` with `Multicast Address = ::` and `Maximum Response Delay = 10000 ms`. A host may choose a random delay of no more than 10 seconds before reporting its groups. If another host reports the same group first, an MLDv1 host may cancel its pending Report to reduce message count. MLDv2 removes this suppression: a host does not cancel a pending Report just because it hears another host's Report.

## How does a host report membership?

When an application joins or leaves a group or changes its source set, the host may send an unsolicited report. Routers also send periodic queries. A host need not reply immediately: it chooses a random delay within the query's response interval, allowing multiple changes to be combined in one report and reducing bursts. MLDv1 can suppress Reports among hosts interested in the same group; MLDv2 does not. Routers aggregate group/source state per interface; a snooping switch needs to see reports on LAN ports to learn which ports have receivers. The randomized response delay still spreads replies to a query; one report can also bundle multiple group records. [RFC 9776](https://www.rfc-editor.org/rfc/rfc9776.html) and [RFC 9777](https://www.rfc-editor.org/rfc/rfc9777.html) specify the current behavior.

IGMPv3/MLDv2 reports can contain multiple **group records**. Each record describes current state, changes filter mode, or adds/removes sources:

- **INCLUDE(S):** receive only from sources in set S. An empty set means no interest in the group in this mode.
- **EXCLUDE(S):** receive from sources outside S. EXCLUDE with an empty set commonly means joining the group from any source.
- **ALLOW_NEW_SOURCES / BLOCK_OLD_SOURCES:** update the source list without necessarily changing mode.
- **CHANGE_TO_INCLUDE / CHANGE_TO_EXCLUDE:** switch between the two modes.

When reading the report bytes, the `M` field in the header gives the number of group records in the message. Each record starts with `Record Type` (8 bits), `Aux Data Len` (8 bits, in 32-bit words), and the source count `N` (16 bits); then comes the group address (32 bits in IGMP, 128 bits in MLD) and exactly `N` source addresses. The format reserves space for auxiliary data as a future extension, but current IGMPv3 and MLDv2 define none: senders must set its length to zero, and receivers ignore it if present. A report therefore does not mean one group; use `M` and `N` to find the next record boundary.

The semantics are include or exclude per group; SSM commonly means interest in a particular source. Do not confuse application membership with network-wide multicast routing state.

Some devices also support **Lightweight IGMPv3/MLDv2** under RFC 5790: a compatible subset of the full protocols, usually retaining INCLUDE and EXCLUDE with an empty source list but not arbitrary source blocking. A version label alone does not tell you how much filtering a device supports; check the actual router/switch mode and capabilities.

## Router queries, querier, and timers

There are three query types: **general query** asks about all groups; **group-specific query** checks one group; **group-and-source-specific query** checks a particular source set. A specific query is commonly sent after a reported change and before the router stops forwarding traffic, to confirm that no listener still needs the flow.

Query fields show what the router is asking and how long hosts have to answer:

| Field | How to read it |
| --- | --- |
| Group Address + Number of Sources (`N`) | Zero group address and `N=0`: general query. Nonzero group and `N=0`: group-specific. Nonzero group with a source list: group-and-source-specific. |
| Maximum Response Code | The upper bound before a host sends a report; the host chooses a random response time within it. IGMPv3 uses 0.1-second units and MLDv2 uses milliseconds; their field widths and thresholds for extended encoding differ. |
| `S` flag | Asks receiving routers not to update their normal router timers. It does not cancel querier election or suppress host-side query processing. |
| `QRV` | Advertises the Robustness Variable so other routers can synchronize timers. A zero value tells receivers to use an appropriate default or local configuration. |
| `QQIC` | Advertises the Query Interval in seconds. This is an 8-bit field; values from 128 onward use an exponent/mantissa form, like large IGMP Max Resp Code values but with different units and meaning. |

The source list in a Query is bounded by the link MTU. For example, with a 1500-byte Ethernet MTU, the IPv6 packet uses 40 bytes for the base header and 8 bytes for Hop-by-Hop Options containing Router Alert; the MLD Query fields through `N` use another 28 bytes. That leaves `1500 − 40 − 8 − 28 = 1424` bytes for source addresses. Each IPv6 address takes 16 bytes, so under these assumptions the Query can carry at most `floor(1424 / 16) = 89` sources. A different link MTU or additional headers changes the limit.

### Decode each time field with its own units

“Exponential encoding” is not one shared formula. Identify the exact field and unit before converting its value:

In the two extended formulas, `M` contains only the low bits; adding `16` or `4096` restores the format's implicit leading bit. Because the bit ranges do not overlap, this addition is equivalent to the OR operation used in the RFCs.

| Field | Linear values | Extended values |
| --- | --- | --- |
| IGMPv3 `Max Resp Code` (8 bits) | If `C < 128`, the maximum response time is `C × 0.1 s`. | If `C ≥ 128`: `E = (C >> 4) & 7`, `M = C & 15`; time is `((M + 16) << (E + 3)) × 0.1 s`. |
| MLDv2 `Maximum Response Code` (16 bits) | If `C < 32768`, the delay is `C ms`. | If `C ≥ 32768`: `E = (C >> 12) & 7`, `M = C & 4095`; delay is `(M + 4096) << (E + 3) ms`. |
| IGMPv3/MLDv2 `QQIC` (8 bits) | If `C < 128`, the Query Interval is `C s`. | If `C ≥ 128`: `E = (C >> 4) & 7`, `M = C & 15`; Query Interval is `(M + 16) << (E + 3) s`. |

Check the transition values: IGMP code 127 means 12.7 seconds, while 128 means 12.8 seconds; MLD code 32767 means 32.767 seconds, while 32768 means 32.768 seconds and begins the extended encoding. Do not apply the IGMP formula to MLD just because both fields are called a maximum response. These formulas and units follow current RFCs 9776/9777; decode an old book capture according to the message version. The book gives 32769 as the MLD threshold, while RFC 9777 starts extended encoding at 32768; use the current RFC when decoding packets.

In the book's packet capture, IPv4 destination `224.0.0.1`, Group Address `0.0.0.0`, and `N=0` identify a general query. Maximum Response Time is 10 seconds, QRV is 2, and Query Interval is 125 seconds. Those are values from that capture, not defaults for every network. The corresponding IPv6 query uses the all-nodes address `ff02::1`; both IGMP and MLD remain link-scoped.

Multiple multicast routers may share a link, but each subnet has one **querier** sending periodic queries. For IGMP, the router with the lowest IPv4 address becomes querier; for MLD, routers compare their link-local IPv6 addresses. Other routers monitor queries and take over when the querier stops operating. IGMPv3/MLDv2 let the querier advertise its Query Interval and Robustness Variable so other routers can synchronize state.

Timers determine how long a router retains membership state and how much control traffic it sends. Query Interval, Query Response Interval, Last Member Query Interval/Count, and the Robustness Variable work together; higher robustness tolerates more packet loss but generates more reports and queries. IGMPv3/MLDv2 queries can advertise the parameters in use, so inspect the active querier rather than applying one timer set to every network. See [RFC 9776](https://www.rfc-editor.org/rfc/rfc9776.html) and [RFC 9777](https://www.rfc-editor.org/rfc/rfc9777.html).

## IGMP/MLD snooping on a switch

A Layer 2 switch can inspect IGMP/MLD queries and reports to remember which ports have receivers for a group/source. Correct snooping can limit multicast to relevant ports. Without snooping or a querier, some switches flood multicast in the VLAN or lose state when it times out. MLD snooping must distinguish MLD in ICMPv6 from other ICMPv6 messages; do not block Neighbor Discovery or PMTUD just because the switch handles MLD.

With IGMPv1/v2, a host can hear another host's report and suppress its own. If a snooping switch forwards reports in the wrong direction, it may fail to learn the port of the silent host. The snooper must therefore handle the report path to multicast-router ports correctly; report-suppression rules are not identical across all IGMP/MLD versions. RFC 4541 is informational switch guidance, not a replacement for IGMP/MLD standards.

Snooping does not replace a multicast router. Router membership determines which groups to forward across Layer 3 interfaces; switch snooping optimizes Layer 2 branches within a VLAN. Many devices need a querier to refresh snooping state reliably. When multicast is lost, inspect host joins, queries and reports, querier, snooping table, and multicast routing together.

## How does a switch find multicast-router ports?

Finding multicast routers is a different problem from tracking listener membership. **Multicast Router Discovery (MRD)** standardizes this exchange so a snooping switch can learn where to send reports, queries, and multicast data without depending on a particular multicast-routing protocol. Listening for membership Queries alone is not enough to identify every router: suppression can keep another router from sending a Query that the switch could observe.

| Message | IPv4 | IPv6 | Purpose and destination |
| --- | --- | --- | --- |
| Advertisement | IGMP type `0x30` (48) | ICMPv6 type `151` | Router announces that multicast forwarding is enabled on the interface; sent periodically and in response to Solicitations, to All-Snoopers (`224.0.0.106` / `ff02::6a`). |
| Solicitation | IGMP type `0x31` (49) | ICMPv6 type `152` | A device asks multicast routers on the link for an Advertisement; sent to All-Routers (`224.0.0.2` / `ff02::2`). |
| Termination | IGMP type `0x32` (50) | ICMPv6 type `153` | Router announces that the interface will no longer forward multicast; sent to All-Snoopers. |

An Advertisement carries three values that let a snooper/router compare configuration on the link: `Advertisement Interval` is the periodic interval in seconds; `Query Interval` is the active QQI, also in seconds; `Robustness Variable` is the membership protocol's current value. QQI is the decoded value, not the encoded QQIC field in a Query. If IGMP/MLD is not enabled on the interface, Query Interval is zero; if IGMPv1 or no membership protocol is in use, Robustness Variable is zero. RFC 4286 sets the default Advertisement Interval to 20 seconds, permits configuration from 4 to 180 seconds, and adds jitter equal to 2.5% of that interval so multiple routers do not advertise in lockstep. With the 20-second default, jitter is 0.5 seconds; the default `NeighborDeadInterval` is three times the advertised interval plus jitter: `3 × (20 + 0.5) = 61.5 seconds`.

MRD messages are link-scoped: IPv4 uses the IGMP protocol, IPv6 uses ICMPv6; TTL/Hop Limit is 1 and Router Alert is present. The IPv6 source must be the interface's link-local address. Advertisements and Terminations go to All-Snoopers; Solicitations go to All-Routers. Every message has a checksum; Solicitation and Termination send zero in their Reserved field. This is an exchange between multicast routers and snooping devices, not application membership or a host's default-gateway discovery mechanism.

A switch tracks Advertisements from each router. If it hears none before `NeighborDeadInterval`, it treats that router as unreachable. On a valid Termination, a receiver sends a Solicitation to check again; it removes the router only if no Advertisement arrives within the dead interval. This prevents immediate trust in a forged Termination. MRD is still a link protocol, so messages should be rate-limited and receivers should validate the checksum and source/destination addresses. Those checks do not cryptographically authenticate the sender; a rogue device in the same VLAN may still forge an Advertisement unless additional protection is configured.

## Robustness and security

IGMP/MLD rely on state and timers. Lost queries or reports can cause either unwanted traffic to continue or a valid receiver to stop receiving it. State-change reports and specific queries may be retransmitted; the robustness parameter adjusts the trade-off between resilience and control traffic.

A malicious device on the link may join many groups to consume bandwidth or CPU, send queries that trigger too many reports, or forge a query from a low address to influence querier election and timers on an unprotected device. Control membership and group/source/rate limits according to device capability, and protect the access layer. This is a link control protocol; access scope and implementation vulnerabilities matter more than simply blocking all multicast.

## Summary

- IGMP manages IPv4 membership; MLD manages IPv6 membership through ICMPv6.
- Membership is per interface and maintained as soft state.
- Queries and reports can be identified by protocol number or ICMPv6 type; TTL/Hop Limit is 1.
- IGMPv3/MLDv2 add source filters; include/exclude modes describe desired traffic.
- A querier sends periodic queries; routers confirm leaves with specific queries and use timers/retransmission.
- Switch snooping optimizes Layer 2 ports; multicast routers still handle Layer 3 forwarding.
- MRD helps a switch find multicast-router ports; it does not replace IGMP/MLD membership.
- When multicast fails, check queries, reports, querier, snooping, and routing together.

## Check your understanding

**Does joining a group mean an Internet router knows about my host?** No. A report updates membership on the link; network-wide multicast routing is separate.

**Is MLD a separate protocol equivalent to IGMP?** It serves a similar purpose, but MLD messages are ICMPv6.

**Does not seeing multicast on a switch port prove that the application never joined?** Not by itself. Check the host join, VLAN and querier, snooping, and route state.

**Does a Termination make the switch remove a router immediately?** No. It checks the checksum/addresses and sends a Solicitation; it removes the router only if no Advertisement arrives before `NeighborDeadInterval`.

**RFC 9805 deprecates IPv6 Router Alert, so did MLD remove that option?** No. RFC 9805 only prevents new protocols from using it; current MLD still requires Router Alert in Hop-by-Hop Options.

## Read next

To distinguish a group IP address from the actual MAC address used on a LAN, see [Broadcast, multicast, and IGMP/MLD](/en/notes/network/ip-multicast-broadcast/).
