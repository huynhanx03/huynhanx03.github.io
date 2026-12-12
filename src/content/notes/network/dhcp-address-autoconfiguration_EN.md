---
title: "DHCP and network address autoconfiguration"
category: "Network"
tags: ["network", "dhcp", "ipv4", "ipv6"]
description: "Follow how a host receives IPv4 configuration, renews a lease, configures itself without DHCP, and coordinates DHCP with DNS."
updated: 2026-10-29
translationKey: "network/dhcp-address-autoconfiguration"
---

When a computer first joins a network, it does not know its IP address, subnet, gateway, or DNS resolver. If an administrator has to enter each value on every device, moving between networks or changing the infrastructure can leave stale configuration behind. **DHCP** solves this by letting a server provide configuration for a limited period called a *lease*.

We will follow a new host from having no address, see why an OFFER is not enough to use one, and then trace what happens as the lease approaches expiration. At the end, we connect that model to IPv4 link-local addressing, IPv6 SLAAC, and DNS.

## How does a DHCPv4 lease get negotiated?

Suppose a client has just joined subnet `10.42.0.0/24`. It has no address, so it sends DHCPDISCOVER from `0.0.0.0:68` to the broadcast address on UDP port 67. Two servers hear the request and make offers:

| Step | Message | What happens in this example |
| --- | --- | --- |
| 1 | **DISCOVER** | The client searches for a DHCP server; `xid` identifies the pending transaction. |
| 2 | **OFFER** | Server A offers `10.42.0.37`; Server B offers `10.42.0.52`. Each offer may include a lease duration and options. |
| 3 | **REQUEST** | The client broadcasts its choice, `10.42.0.37`, and Server A's Server Identifier. Other servers learn which offer was selected. |
| 4 | **ACK** | Server A confirms the binding and lease. After checking that the address is not already in use, the client can configure the address and accepted parameters. |

An OFFER is only a proposal. The client should not treat the address as its own until the server confirms it with an ACK. If the server can no longer provide the requested address, it may return a NAK; the client must then follow the appropriate state transition instead of continuing to use the old address by assumption.

In some networks, when the client and server both support **Rapid Commit**, they can finish with DISCOVER → ACK and skip OFFER → REQUEST. The server commits the binding in the ACK; the client still needs to check the configuration and detect address conflicts. This saves one exchange but changes the trade-off when multiple servers may allocate leases, so it is not the default in every network.

## Reading the BOOTP header in a DHCPv4 packet

DHCPv4 keeps BOOTP's fixed 236-byte header and turns its final area into a list of options. The offsets below start at the first byte of the **BOOTP/DHCP message inside UDP**; they do not include Ethernet, IP, or UDP headers. Keep three layers of meaning separate: the header describes the transaction and reply path; the address fields show the client's state; options carry the DHCP message type and negotiated configuration.

| Byte | Field | How to read it in a packet capture |
| --- | --- | --- |
| 0 | `op` (1 byte) | `1` is a client BOOTREQUEST; `2` is a server BOOTREPLY. This is the BOOTP format's request/reply direction, **not** DISCOVER/OFFER/REQUEST/ACK. The DHCP message type is in option 53. |
| 1–2 | `htype`, `hlen` (1 byte each) | Hardware type and the number of meaningful hardware-address bytes. Ethernet commonly uses `htype=1`, `hlen=6`; do not assume every client uses an Ethernet MAC. |
| 3 | `hops` (1 byte) | The client initializes this to 0. A relay may use it when forwarding through multiple hops; inspect it alongside `giaddr` to recognize relay handling. |
| 4–7 | `xid` (4 bytes) | Transaction ID used by the client to match a reply to a pending request. It is not authentication and does not protect a transaction from spoofing. |
| 8–9 | `secs` (2 bytes) | Seconds elapsed since the client began address acquisition or renewal. |
| 10–11 | `flags` (2 bytes) | The first bit is the broadcast flag `B`; `0x8000` asks the server or relay to prefer a broadcast reply when the client cannot yet receive unicast. The remaining bits are reserved and must be zero. |

| Byte | Field | The question it answers |
| --- | --- | --- |
| 12–15 | `ciaddr` (4 bytes) | “Which address is the client already using?” The client normally fills this in when it has an address and is renewing/rebinding; it is usually `0.0.0.0` during initial configuration. |
| 16–19 | `yiaddr` (4 bytes) | “Which address is being offered or assigned to the client?” The historical name means *your IP address*. |
| 20–23 | `siaddr` (4 bytes) | Address of the server to use in the next bootstrap step, such as a server that supplies a boot image. This is **not** the DHCP Server Identifier; that is option 54. |
| 24–27 | `giaddr` (4 bytes) | DHCP relay agent's IP address. The server uses this context to choose the right network/pool and send its reply to the relay, which forwards it to the client. It is usually zero when no relay is involved. |

| Byte | Field | Meaning and limits |
| --- | --- | --- |
| 28–43 | `chaddr` (16 bytes) | Area for the client's hardware address; `hlen` says how many leading bytes are meaningful. With Ethernet, usually only the first six bytes are the MAC. If supplied, the DHCP Client Identifier is the key the server must use to identify the client, and it may differ from the MAC. Neither identifier is **authentication**. |
| 44–107 | `sname` (64 bytes) | Optional server name in the BOOTP format. DHCP may reuse this area to hold options. |
| 108–235 | `file` (128 bytes) | Boot-file name in the BOOTP format. DHCP may also reuse this area to hold options. |
| From 236 | `options` (variable length) | Starts with the magic cookie `63 82 53 63` (decimal `99, 130, 83, 99`), followed by DHCP options. Ordinary options use code–length–value encoding; Pad (`0`) and End (`255`) are one-byte markers. Option 53 carries the message type, such as DISCOVER or ACK. |

Because `sname` and `file` are part of the fixed header, a capture does not always contain a server name or boot filename there. If option 52 (*Option Overload*) has value `1`, the `file` area carries additional options; value `2` uses `sname`; value `3` uses both. In that case, decode those areas as continuations of the option list, not as text strings. This is why the same offset can have different meanings depending on option 52.

Try reading a fresh DHCPDISCOVER from an Ethernet client: `op=1`, `htype=1`, `hlen=6`, `hops=0`; `xid` is the value the client will match in the reply; `ciaddr=0.0.0.0` because it has no address yet; `giaddr=0.0.0.0` because no relay has forwarded the packet; `chaddr` contains six MAC bytes; the `B` flag may be set if the client cannot yet receive unicast. In the options area, option 53 confirms that this is DISCOVER, and other options can list the parameters the client wants. If a relay forwards the packet, look for a nonzero `giaddr`; to identify the selected server, look for option 54 instead of inferring it from `siaddr`.

Options add meaning to the lease: subnet mask, router, DNS resolver, domain search list, lease duration, and a list of parameters requested by the client. Some specialized options also carry a location or the address of a server the client can query. They are not universal IP parameters, and each group does a different job.

## DHCP can help discover location and services

Keep two questions separate: **is DHCP sending location data, or only telling the client where to ask for it?** Also distinguish a location-based service lookup from services that help a mobile device move between networks.

| Need | What does DHCP send? | Next step and limit |
| --- | --- | --- |
| Tell the client its location | **LCI** can be geographic coordinates through GeoConf/GeoLoc or a civic address through Civic Location. Coordinates have a datum and resolution/uncertainty; civic data has fields such as country, city, street, and building. The `what` field says whether the data describes the client, a nearby network element, or the DHCP server. | A server can infer location from a relay's Circuit ID and a map of network ports instead of reading GPS. The data may therefore describe where the network connection ends, not the user's exact position. Judge detail from its source and uncertainty fields; do not infer accuracy from the number of coordinate digits. |
| Find a location server | With HELD, DHCP provides the access network's domain name. The client uses U-NAPTR to find the URI of a **Location Information Server (LIS)**, then requests location through HELD. | DHCP only helps discover the LIS here; this option does not directly carry coordinates or a civic address. This path differs from sending LCI itself. |
| Find the right service for a location | The **LoST** option provides the FQDN of a LoST server. | The client sends a location and a service identifier, such as a service URN; LoST maps them to one or more service URIs and can return the service boundary. The right provider may be determined by jurisdiction, not by geometric distance. DHCP does not find a hospital or contact the service on the application's behalf. |
| Discover mobility services | **MoS** can give a client the addresses or names of IEEE 802.21 Information, Event, and Command servers. **ANDSF** provides the address of a server with network-discovery/selection policy in a 3GPP mobile context. | The client or a higher-layer protocol must contact those servers and make the next decision. DHCP does not switch between Wi-Fi and cellular, control the radio, or complete a handoff. |

For example, a relay receives a client on `building-A/floor-3/port-18` and forwards that Circuit ID to the DHCP server. If the administrator has mapped the port, the server can send the corresponding location; the client may also receive a LIS or LoST server name if it requests the option and the components support it. An application that needs a service lookup sends **location + service type** to LoST to obtain a URI and service boundary. These are separate steps: DHCP distributes data or a discovery point, and the application contacts the service afterward.

Location is sensitive data. DHCP messages do not encrypt it; Civic/GeoLoc values and even a Relay ID can reveal where a client is connected. The location source may identify a port or Wi-Fi coverage area rather than the device's exact position. Send only the detail needed, restrict who can observe or alter the response, and check accuracy and update time. Receiving LCI does not prove that a location system is accurate enough for emergency services.

A server can manage addresses in several ways: **dynamic allocation** lends an address for a lease and may later reclaim it; **automatic allocation** assigns a more stable address from a pool according to policy; or **manual allocation**, where an administrator preassigns the address and DHCP only supplies other parameters. Names and exact behavior can differ between products. A reservation maps a client identifier to an address through server configuration, but does not prove that the device has been authenticated.

## Follow a lease to expiration

A DHCP address is not a permanent right to use an address. Suppose the client receives an eight-hour lease. If the server does not supply other values, RFC 2131 recommends T1 at roughly half the lease and T2 at roughly seven-eighths:

1. **Before T1:** the client uses its current address. The lease is still valid.
2. **At T1 (four hours in this example):** the client normally sends a unicast DHCPREQUEST to the server that granted the lease to ask for an extension.
3. **At T2 (seven hours):** if renewal has not succeeded, the client enters *rebinding* and broadcasts DHCPREQUEST so another appropriate DHCP server can answer.
4. **When an ACK renews the lease:** the server confirms a new lease; the client updates its expiration time.
5. **If the lease expires without an ACK:** the client must stop using the leased address and restart configuration.

The server may provide different T1/T2 values, and the times are varied slightly so clients do not all contact the server simultaneously. A missed reply does not immediately invalidate the lease; the client's state and remaining lease time determine what happens. [DHCP relay, lease renewal, and options](/en/notes/network/dhcp-relay-renewal/) follows the states and packet paths in more detail.

Not every DHCP message is part of DORA. **DHCPINFORM** requests extra parameters when an address was configured another way; **DHCPRELEASE** reports that an address is being returned early; **DHCPDECLINE** reports a conflict with an address the client received. A client that already has an old lease may also check whether it can keep using that address after restarting instead of beginning as a completely new client.

## When there is no DHCPv4 server

A host can choose an IPv4 link-local address in the range `169.254.1.0`–`169.254.254.255`; the first and last 256 addresses in `169.254.0.0/16` are reserved and are not chosen for hosts. Before adopting an address, the host uses ARP to check for a conflict; it keeps checking while the address is in use because two separate links may later be joined. If it detects a duplicate, it must select another address. Link-local addressing only works on the same link; it does not provide a default gateway, DNS, or a path to the Internet. If the network needs external access, investigate why DHCP is unavailable instead of treating link-local addressing as complete configuration.

## DHCP and DNS do different jobs

DHCP can tell a client **which resolver to use** and which search domain to apply. A system can also coordinate DHCP with dynamic DNS to register a name-to-address record when a lease is created, changed, or removed. The FQDN option lets the client and server exchange the full name and assign responsibility for updates; systems often need to manage both forward address records (A/AAAA) and reverse records (PTR). DNS UPDATE is a conditional operation that changes a zone, not an ordinary DNS query.

These actions do not automatically happen together: receiving a DNS option does not mean a hostname has been registered; receiving a lease does not guarantee that an old record was removed. Administrators need to restrict who can update a zone, choose where forward and reverse records are managed, and clean up records left behind when a lease changes. See [DNS updates and zone management](/en/notes/network/dns-message-zones-and-updates/) for the DNS side.

## When DHCPv4 messages need authentication

DHCPv4 does not prove by itself that a reply came from an authorized server. [RFC 3118](https://www.rfc-editor.org/rfc/rfc3118.html) defines Authentication option **90**, which lets a client and server authenticate messages with a shared secret configured ahead of time. With *delayed authentication*, the client requests the mechanism in DISCOVER; the server puts authentication information in OFFER; after checking the offer, the client uses the same secret in REQUEST and then checks ACK.

In the mechanism specified by RFC 3118, the option carries Protocol, Algorithm, Replay Detection Method (RDM), a replay-detection value, and authentication information. Protocol `1`, Algorithm `1` uses HMAC-MD5; RDM `0` uses a monotonically increasing counter, which can be represented by a timestamp. In an authenticated message, Authentication Information contains a 32-bit Secret ID that selects the key and a 128-bit HMAC-MD5 value. The receiver checks the replay value and recomputes the MAC over the DHCP message; it sets the MAC field, `giaddr`, and `hops` to zero during calculation because a relay may change the latter two fields. It discards the message if the replay value is unacceptable or the MAC does not match. This checks whether the message matches a configured key and whether it was modified or replayed according to that counter.

This provides **authentication and integrity, not encryption**: a network observer can still read the DHCP contents. Keys must be distributed securely and managed for each client/server; RFC 3118 does not solve authentication while roaming across administrative domains. The book gives two reasons this mechanism did not see widespread use: keys have to be distributed to clients and servers, and the option was specified after DHCP was already widely deployed. A client may also accept unauthenticated messages according to local policy, so seeing option 90 does not mean every exchange is required to pass authentication. The mechanism does not stop every denial-of-service attack; in particular, DHCPDISCOVER is not protected by a MAC in this model.

A relay can change `giaddr`/`hops` and add Option 82 after the client sends its request. Therefore, RFC 3118's MAC check does not cover those relay fields. See [DHCP relay, lease renewal, and options](/en/notes/network/dhcp-relay-renewal/) to distinguish client–server authentication from authentication of metadata on the relay–server hop.

## IPv6 can use several configuration sources at once

In IPv6, a host usually creates a link-local address when its interface comes up, then learns a default router and prefix information through Router Advertisements (RAs). A prefix in an RA may allow **SLAAC** to create an address; DHCPv6 can allocate addresses or prefixes with stateful behavior, or provide additional parameters statelessly. DNS can come from DHCPv6 or from DNS options in an RA. These sources can coexist.

DHCPv6 does not replace RAs for announcing a default router. The M/O flags in an RA signal a DHCPv6 model, while each prefix's A/L flags indicate whether the prefix can be used for SLAAC and for on-link decisions. See [IPv6 SLAAC, DHCPv6, and address lifetimes](/en/notes/network/dhcpv6-slaac-and-address-lifecycle/) for addresses, lifetimes, DAD, and Prefix Delegation.

## Check your understanding

**Two servers send different OFFERs. When does the client tell them which offer it selected?** When it broadcasts a REQUEST containing the Server Identifier and requested address. That REQUEST tells the other servers they were not chosen; the selected server still has to send an ACK.

**The client loses contact with its server at T1. Must it drop the address immediately?** No. The lease remains valid while the client tries to renew; at T2 it enters rebinding. It must stop using the leased address only if the lease expires without renewal.

**Does receiving a DNS resolver through DHCP prove that the hostname is registered in DNS?** No. Configuring a resolver and updating DNS records are separate operations.

**Does option 90 make DHCP contents private?** No. HMAC authenticates the message and checks integrity; it does not encrypt the payload.

**Does option 90 authenticate the Circuit ID in Option 82?** No. RFC 3118 excludes relay metadata from its MAC calculation; the relay and server need a separate mechanism, such as RFC 4030's Authentication suboption.

**A DHCP reply contains a LoST server name and coordinates. What does the application send to LoST?** The location together with the requested service identifier. DHCP only provided location data and a way to discover the LoST server; it did not perform the mapping.

**Do six decimal places in a coordinate prove that the client is known to within a meter?** No. The encoding's resolution/uncertainty and the source that produced the location matter. More written digits do not make the original measurement more accurate.

## Standards references

[RFC 2131: DHCPv4](https://www.rfc-editor.org/rfc/rfc2131.html), [RFC 3118: Authentication for DHCP Messages](https://www.rfc-editor.org/rfc/rfc3118.html), [RFC 4039: DHCPv4 Rapid Commit](https://www.rfc-editor.org/rfc/rfc4039.html), [RFC 3927: IPv4 link-local](https://www.rfc-editor.org/rfc/rfc3927.html), [RFC 5227: IPv4 Address Conflict Detection](https://www.rfc-editor.org/rfc/rfc5227.html), [RFC 6225: GeoConf/GeoLoc coordinates](https://www.rfc-editor.org/rfc/rfc6225.html), [RFC 4776: Civic Location](https://www.rfc-editor.org/rfc/rfc4776.html), [RFC 5986: LIS discovery](https://www.rfc-editor.org/rfc/rfc5986.html), [RFC 5222: LoST protocol](https://www.rfc-editor.org/rfc/rfc5222.html), [RFC 5223: DHCP-based LoST server discovery](https://www.rfc-editor.org/rfc/rfc5223.html), [RFC 5678: MoS service discovery](https://www.rfc-editor.org/rfc/rfc5678.html), [RFC 6153: ANDSF server discovery](https://www.rfc-editor.org/rfc/rfc6153.html), [RFC 7819: DHCP privacy considerations](https://www.rfc-editor.org/rfc/rfc7819.html), [RFC 7824: DHCPv6 privacy considerations](https://www.rfc-editor.org/rfc/rfc7824.html), [RFC 2136: DNS UPDATE](https://www.rfc-editor.org/rfc/rfc2136.html), [RFC 4702: FQDN option for DHCPv4](https://www.rfc-editor.org/rfc/rfc4702.html), and [RFC 4704: FQDN option for DHCPv6](https://www.rfc-editor.org/rfc/rfc4704.html).

## Read next

If the server is outside the client's subnet, a DHCP relay forwards the transaction across the router without turning a broadcast into a network-wide broadcast.
