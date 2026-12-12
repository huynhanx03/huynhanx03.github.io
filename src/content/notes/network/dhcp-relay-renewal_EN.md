---
title: "DHCP relay, lease renewal, and options"
category: "Network"
tags: ["network", "dhcp", "relay", "configuration"]
description: "Follow DHCP across subnets, trace renew and rebind, and understand relay metadata and trust boundaries."
updated: 2026-10-29
translationKey: "network/dhcp-relay-renewal"
---

An initial DHCPDISCOVER is a broadcast on the client's link. A router does not forward that broadcast to every other network by default; doing so would spread a local configuration request beyond its intended scope. A **DHCP relay** is an explicitly configured component that carries the transaction to a server on another subnet.

We will trace a client in VLAN `10.42.0.0/24` to a DHCP server on a management network and back. Then we will follow an eight-hour lease to identify when the client can still use its address, when it must ask another server, and what changes when it receives a NAK.

## How does a relay forward DHCPv4?

Suppose the relay has interface `10.42.0.1` on the client VLAN and knows server `10.0.0.10`:

1. The client broadcasts DISCOVER in `10.42.0.0/24`.
2. The relay receives the broadcast and forwards the message to `10.0.0.10`. It fills `giaddr` with its address on the client link.
3. The server uses `giaddr` to identify the subnet that needs an address, selects the `10.42.0.0/24` pool, and replies to the relay.
4. The relay forwards the OFFER or ACK to the correct link and client.

`giaddr` tells the server which link the request came from; it is not the address being assigned to the client. The DHCP transaction is still matched using `xid` and the client identifier. Once the client has a lease and knows the server, renewal at T1 is normally sent directly to that server by unicast. If renewal has not succeeded by T2, the client moves to broadcast rebinding. A relay therefore commonly sees discovery and initial allocation, but may not see every renewal.

## Option 82 adds access-link context

The DHCPv4 Relay Agent Information option, commonly called **Option 82**, lets a relay add information known only to the access network. Two common examples are **Circuit ID** (the incoming port, VLAN, or circuit) and **Remote ID** (an access-device or subscriber identifier according to configuration). A server can use this metadata to choose a more specific pool or policy than `giaddr` alone allows.

The trust flow matters: the relay adds the option to a request; the server responds and echoes the metadata to the relay; the relay normally removes the option before forwarding the message to the client. Because the server may use these values to decide what configuration to provide, only trusted relays should supply that context. Access devices must correctly reject or process metadata forged by a client; a value is not trustworthy merely because it is called a Circuit ID.

## Authenticate relay metadata separately from the client

DHCPv4 Authentication option 90 authenticates messages between a client and server, but it does not cover Option 82 that a relay adds after receiving the message. RFC 3118 deliberately excludes Option 82 from its MAC calculation because the client did not have that data.

[RFC 4030](https://www.rfc-editor.org/rfc/rfc4030.html) defines an **Authentication suboption** inside Option 82 so the relay and server can verify relay metadata separately. The relay and server configure a shared secret; Algorithm 1 uses HMAC-SHA1 with a 32-bit Key ID and a 160-bit tag, while RDM 1 uses an increasing counter to detect replayed messages. The server should trust relay metadata only after validating the suboption; the server creates a separate suboption in its reply for the relay to check before forwarding.

This is still authentication/integrity checking, not payload encryption, and it does not prove the identity of the end client. Both sides must support the feature and configure matching keys/counters; RFC 4030 treats it as optional and recommends that it be disabled by default. IPsec under RFC 8213 can protect the relay–server hop, but that is a different mechanism from the suboption's HMAC.

## DHCPv6 relays use a separate message wrapper

DHCPv6 does not use `giaddr` as DHCPv4 does. A client sends from UDP port 546 to the link-scoped multicast address `ff02::1:2` on server port 547; a relay can wrap the message in **RELAY-FORW**. That message carries a `link-address` for the server to identify the link that needs configuration, plus options such as Interface-ID when the return path needs an explicit interface. The server sends **RELAY-REPL**; the relay unwraps it and forwards the message to the client link. Relays can be nested, so the server processes the response through the same relay chain.

DHCPv6 relay metadata is also infrastructure context that needs protection. Do not treat Option 82 and DHCPv6 relay options as the same format: they serve similar purposes, but use different messages, link fields, and encapsulation.

## A Layer 2 switch can add relay context without routing

A Layer 3 relay has an IP address and can forward packets between subnets. A Layer 2 switch only bridges frames; it may know which port a client entered through, but it does not have the IP functions needed for an ordinary relay. A **Lightweight DHCPv6 Relay Agent (LDRA)** puts relay behavior on the access switch: it intercepts DHCPv6 on a client-facing port, adds port context, and forwards the message toward the server. An LDRA does not assign addresses or route the client's IP traffic.

Suppose a client has just connected to port 7 and sends DHCPv6 `SOLICIT`. The LDRA creates `RELAY-FORW`, wraps the original message in `Relay Message`, sets `link-address` to `::` because the switch cannot identify the subnet using a Layer 3 relay address, and copies the client's IP source address into `peer-address`. It adds the configured `Interface-ID` for port 7. The server preserves that context and must include `Interface-ID` in `RELAY-REPL`; the LDRA uses it to check that the interface is valid, unwrap the message, and forward the inner DHCPv6 message to port 7. `Interface-ID` is an opaque value that both sides are configured to understand; a server may use it for policy, but should not parse its internal structure.

If a Layer 3 relay sits between the switch and server, the upstream relay adds another `RELAY-FORW` layer. Each layer has its own `hop-count` and contains the relay message below it; on the way back, each layer is removed in reverse order. This lets the server receive the client's access-port context even though the Layer 2 device has no address for IP relay operation.

An LDRA classifies interfaces as client-facing or network-facing; each client-facing interface is also configured as trusted or untrusted. On the client side, it discards messages meant to come from a server or relay, such as `ADVERTISE`, `REPLY`, `RECONFIGURE`, and `RELAY-REPL`; it also discards `RELAY-FORW` received on an untrusted port. On the network side, it processes only a valid `RELAY-REPL` and forwards it to the interface matching `Interface-ID`. These checks constrain message paths, but they are not cryptographic authentication: an attacker on a port configured as trusted or a rogue relay on the network side still requires an appropriate trust boundary and infrastructure protection. RFC 6221 also recommends rate-limiting client-originated DHCPv6 so one device cannot consume excessive LDRA resources.

For DHCPv4, the book describes a proposed Layer 2 relay design in an Internet-Draft: the switch leaves `giaddr` unset, adds Option 82, and broadcasts/floods the request toward a relay/server; if an LDRA already sees Option 82, it does not add a second copy. A relay may intercept a broadcast reply, remove Option 82, and send it to the original client. The server must then understand messages containing Option 82 even when `giaddr` is not set. The IPv4 document cited by the book is an expired Internet-Draft, not an RFC that standardizes universal behavior; treat this as a proposed design and check the specific device's documentation before applying it.

## Lease Query lets a relay rebuild lost bindings

A relay or access concentrator may need to remember which client uses which address on a particular port or access circuit. A **binding** is the record that associates a leased address with a client identifier and lease lifetime. The device can *glean* this binding by observing DHCP packets as they pass, then use the local table for address anti-spoofing or route installation. If the relay reboots and loses that table, the DHCP server still has the authoritative lease record. **Lease Query** lets the relay ask for that record without making the client request a lease again through DISCOVER–OFFER–REQUEST–ACK. It reads state; it does not allocate, renew, or release a lease.

Suppose the relay's table is empty after a restart. A client at `10.42.0.37` sends a data packet from port 7. The relay can query by IP address, MAC address, or Client Identifier; DHCPv4 also has a Remote ID query for finding bindings associated with the same access circuit. In a DHCPv4 query, `ciaddr` (or the field/options for the selected identifier) is the lookup key. `giaddr` is set to the relay's address so the server knows where to send the answer; in Lease Query, it **does not** select an address pool as it does when the relay forwards a request for a lease.

| DHCPv4 response | Meaning | What should the relay infer? |
| --- | --- | --- |
| `DHCPLEASEACTIVE` | The server has a binding with a lease that is still active; the response may include the client identity, retained relay information, and lease parameters such as T1/T2. | The relay can rebuild its local binding from the returned data. |
| `DHCPLEASEUNASSIGNED` | The server manages the queried address, but there is no active lease for it. This response is used only for a query by IP address. | According to this server, the address has no active lease. |
| `DHCPLEASEUNKNOWN` | The server cannot establish definitive information about the queried address/client. | Do not treat this answer as proof that the address is free; another authoritative server may need to be queried. |
| No response | The query or reply may have been lost, the server may be busy, or the server may not support Lease Query. | This is not a lease state. Retry with backoff so queries do not overwhelm the server. |

For an IP query, DHCPv4 distinguishes “the server manages this address, but has no active lease” from “the server does not know the binding.” That distinction prevents a relay from deleting a binding just because it queried the wrong server. If multiple servers may hold relevant state, the requestor must consider the source and recency of replies instead of treating the first answer as the only truth.

DHCPv6 also has Lease Query, but it uses separate messages and identifiers: a `LEASEQUERY` request looks up an IPv6 address or DUID and may include a `link-address` to identify the link. The server returns `LEASEQUERY-REPLY` with `Client Data`, commonly including the DUID, address/prefix, and the time of the client's last transaction; the data can include a delegated prefix. If the same DUID appears on multiple links, the server can return a list of links so the requestor can query each one instead of merging different bindings. DHCPv6 Lease Query also reads data without changing the binding.

A single query is useful when the relay has just seen a client whose binding is missing locally. If a relay has rebooted and needs to reconstruct thousands of bindings before any traffic arrives, waiting for each client to appear is slow and may miss inactive clients. **Bulk Leasequery** uses TCP to query by Relay ID, link, or Remote ID and return a stream of multiple bindings. In DHCPv6, the server sends an initial `LEASEQUERY-REPLY`, later bindings in `LEASEQUERY-DATA`, then ends that group with `LEASEQUERY-DONE`; the transaction ID ties the pieces to the same query. DHCPv4 has a separate Bulk variant, so do not infer its message names or framing from the DHCPv6 sequence. DHCPv4 Active Leasequery extends this model so a requestor can receive continuous binding updates over a long-lived connection.

Bulk/Active Leasequery is an infrastructure state-synchronization service, not another way for clients to obtain network configuration. A binding can reveal the relationship between an address, a client identifier, and an access location, so the server should limit which requestors and query types are allowed. Keep these TCP flows on a protected network or use protection outside the protocol when they cross an untrusted network. Support depends on the server, relay, and version; a valid message does not mean every implementation has the feature enabled.

## An eight-hour lease reaches T1 and T2

Suppose a server grants an eight-hour lease and sends no separate T1/T2 values. RFC 2131 uses default points near four and seven hours; a server may choose other values, and some *fuzz* helps avoid synchronized load.

| Time | Client state | Where does the packet go? | What happens next? |
| --- | --- | --- | --- |
| After ACK | **BOUND** | The client configures the address and tracks the lease deadline. | At T1 it starts renewal. |
| T1 ≈ 4 hours | **RENEWING** | DHCPREQUEST is normally unicast to the server that granted the lease. | ACK renews the lease and resets timers; NAK tells the client the current address/request is no longer accepted; silence means it keeps retrying. |
| T2 ≈ 7 hours | **REBINDING** | DHCPREQUEST is broadcast so another appropriate server may renew the lease. | ACK renews the lease; if the deadline arrives first, the client must stop using the address. |
| After 8 hours | No valid lease | The client cannot continue sending as though it still leases the address. | It returns to configuration. |

Three events are different: **a lost ACK** causes the client to retry; a **NAK** explicitly says that the current address or request is no longer accepted; **lease expiration** ends the right to use the leased address if it has not been renewed. A NAK normally sends the client back to INIT to find a new lease; it is not another name for a timeout.

DHCPv6 also uses T1/T2 in an Identity Association (IA) so a client renews with its server and rebinds if necessary. Each assigned address or prefix has its own preferred and valid lifetimes. Do not treat DHCPv4 T1/T2, DHCPv6 T1/T2, and an address's own lifetime as one shared timer.

## A server can ask a client to refresh its configuration

Normally the client starts renewal when T1 arrives. If an administrator needs to update configuration earlier — for example, to change DNS or renumber an address — the server can ask one client to begin a new DHCP exchange. Both sides must support the extension; it does not replace the T1/T2 cycle or ordinary DHCP procedure. The request message only triggers that exchange; the actual configuration is carried in the ACK or Reply that follows.

For DHCPv4, **DHCPFORCERENEW** is message type 9, sent by the server as unicast to a client with a lease. The client enters RENEWING and sends DHCPREQUEST using the normal renewal procedure. The server can ACK to renew the lease and return the current options; if the old address is no longer acceptable, it sends NAK, and the client stops using that address, returns to INIT, and broadcasts DISCOVER for new configuration. A client using a manually configured address that previously used DHCPINFORM to ask for options sends a new INFORM; DHCP options must not override its manual settings. If FORCERENEW is lost, the server retransmits with exponential backoff and a limited number of attempts.

FORCERENEW can make a client abandon configuration it is using, so RFC 3203 requires the message to be authenticated with DHCP Authentication; the client must discard a message that fails authentication. This still does not make the mechanism immune to denial of service: an attacker can send many bogus messages that make the client spend resources on authentication.

For DHCPv6, the server sends **RECONFIGURE** by unicast to a client that has agreed to receive this kind of request. The client signals agreement with the **Reconfigure Accept** option; if the option is absent, the default is not to accept RECONFIGURE. The **Reconfigure Message** option inside RECONFIGURE selects the next exchange: Renew, Rebind, or Information-request. The client sends that message, and the server returns addresses, prefixes, or configuration options in Reply. RECONFIGURE itself does not carry the new configuration, and the client must not abandon existing leases just because it received this message.

RFC 9915 requires DHCPv6 RECONFIGURE to be authenticated with the Reconfiguration Key Authentication Protocol (RKAP). The server sends a 128-bit key during the initial exchange; later it computes an HMAC-MD5 and replay-detection value for RECONFIGURE. If an eavesdropper obtains the key from that initial exchange, this protection can be compromised; forged messages can also make clients repeatedly query the server. Therefore, enable reconfiguration deliberately, limit which servers are trusted, and account for active sessions that may be interrupted when addresses or routes change.

## An option is not a command the host must obey

DHCP options can carry a router, DNS resolver, search domain, NTP server, MTU, or classless static route. A client can ignore an unknown option, have it overridden by local policy, or process it differently across operating systems. A packet capture of an OFFER or ACK tells you what the server sent; inspecting the host's route, resolver, and interface tells you what the host actually applied.

DHCPv6 has an Option Request so the client can name the kinds of information it wants. A server returns only options it supports and is configured to provide. In IPv6, an RA can also carry DNS resolver and search-list options; DHCPv6 is not the only source of every parameter. [IPv6 SLAAC, DHCPv6, and address lifetimes](/en/notes/network/dhcpv6-slaac-and-address-lifecycle/) distinguishes the sources.

## Trust boundaries and common failures

DHCPv4 does not authenticate that a reply came from an authorized server by default. A rogue server can provide a wrong gateway or DNS resolver; DHCP starvation can exhaust a pool with many fabricated requests. On a switch, **DHCP snooping** can allow server replies only from configured trusted ports and build a binding table for other checks. It protects only the switch/VLAN scope where it is enabled and depends on correct trust configuration; it does not turn a MAC address or relay ID into a cryptographic identity.

To picture the mechanism, consider an access switch with `Gi1/0/8` connected to a client and `Gi1/0/48` leading to DHCP infrastructure. Assume snooping is enabled on VLAN 20, the client port is **untrusted**, and the path toward the server or relay is **trusted**. In this model, the switch evaluates DHCP messages by the port **on which a packet enters the switch**; `trusted` is an administrator's configuration decision, not cryptographic evidence in the packet.

| Step | Where does the packet enter the switch? | What snooping can do in this model |
| --- | --- | --- |
| The client sends `DISCOVER` | `Gi1/0/8`, untrusted | Allow a valid client request toward the relay/server; depending on the implementation, apply validation or rate limits. |
| The server sends `OFFER` and then `ACK` | `Gi1/0/48`, trusted | Allow the infrastructure-side reply to reach the client. An `OFFER` entering through an untrusted client port is commonly blocked to limit rogue servers. |
| The lease is confirmed as `192.0.2.25` | The DHCP exchange is observed in VLAN 20 | Some switches record a binding containing the IP address, MAC address, VLAN, port, and lease time. Stored fields and the timing of entry removal depend on the device. |
| The host later sends ARP or IP traffic | `Gi1/0/8`, untrusted | Snooping alone does not inspect every ARP/IP packet. If separately enabled, DAI can compare ARP claims with the binding; IP Source Guard can restrict source IP addresses using bindings. |

A binding table is information learned from observed DHCP leases, not a list of every machine on the network. A statically configured host may have no dynamic binding; checking it may require a static binding, an ARP ACL, or another mechanism, depending on the switch. If the table is lost when a switch restarts, features that rely on it may block legitimate traffic until the state is restored or learned again. Check persistence and static-host behavior in the documentation for the actual model and software; DHCP does not define one universal behavior here.

The trust boundary affects both security and connectivity. If a client port is marked trusted, a rogue DHCP server on that port may pass the port-level check; if the server/relay return path is untrusted, legitimate replies may be dropped. Trace the actual packet direction through each switch, VLAN, and relay, then verify that the binding is learned on the expected interface. MAC filtering and Circuit ID do not cryptographically identify a person or device: a MAC can be changed, and a Circuit ID is trustworthy only when the switch/relay creates and protects that metadata.

In IPv6, a rogue RA is a separate risk because an RA can advertise a default router and prefixes. DHCPv6 filtering does not replace RA Guard; both need to follow the access network's trust boundaries. No DHCP option proves by itself that a gateway, DNS server, or other service is safe.

On the relay-to-server path, [RFC 8213](https://www.rfc-editor.org/rfc/rfc8213.html) requires implementations to support IPsec encryption for DHCPv4 relay-to-server and DHCPv6 relay-to-relay/relay-to-server hops, and recommends that operators enable it. This is hop-by-hop infrastructure protection; it does not automatically protect the first host-to-relay link.

When a client receives no lease, follow the packet path in order: link/VLAN → relay receives DISCOVER → `giaddr` or DHCPv6 `link-address` → server receives it → pool has an address → OFFER/ADVERTISE returns through the relay → client sends REQUEST → server ACKs. If the client has an IP but cannot reach a destination, inspect routes, neighbors, DNS, and MTU as separate concerns.

## Check your understanding

**The client sends DHCPDISCOVER, but the server sees nothing. What should you check first?** Confirm that the client and relay are on the expected VLAN/link; then check the relay/helper, server destination, firewall, and the field that identifies the subnet (`giaddr` or DHCPv6 relay link information).

**The client receives a renewal ACK after T1. Does it still need to wait until T2 to broadcast?** No. The ACK renews the lease and the client returns to BOUND with the new deadline. T2 matters only if renewal has not succeeded.

**Option 82 says the Circuit ID is `port 7`. Can you treat that as client authentication?** No. It is metadata supplied by the relay/access network. It is meaningful only when the relay source and metadata path are trusted and the server interprets the policy correctly.

**Option 90 authenticated the client–server exchange. Can the server now trust the Circuit ID in Option 82?** No. The client–server MAC does not cover data added by the relay; the relay and server need to authenticate Option 82 separately, for example with RFC 4030's Authentication suboption.

**The binding table records `192.0.2.25` for the client's MAC on VLAN 20, but the client sends an ARP message claiming that IP belongs to another MAC. Does DHCP snooping automatically block ARP?** Not necessarily. Snooping supplies lease data; DAI is a separate mechanism that can check the IP–MAC pair against that binding if it is enabled on the relevant VLAN/port.

**The relay queries by IP and receives `DHCPLEASEUNKNOWN`. Can it delete the binding and treat the IP as free?** No. `UNKNOWN` means this server cannot confirm the binding; that differs from `UNASSIGNED`, which says the server manages the IP but has no active lease. The relay must consider which server answered or query another authoritative server.

**A relay has rebooted and needs to restore thousands of bindings before clients send traffic. Should it wait for packets and query one address at a time?** No. If both sides support it, use Bulk Leasequery by Relay ID, link, or Remote ID to retrieve multiple bindings over TCP; a single query restores a binding only when the requestor has a specific lookup key. For DHCPv6, wait for `LEASEQUERY-DONE` to know that the reply stream for that transaction has ended.

**The LDRA has no IP address and sets `link-address=::`. How can the server reply to the right client port?** The LDRA puts that port's `Interface-ID` in `RELAY-FORW`; the server echoes it in `RELAY-REPL`, and the LDRA uses it to send the unwrapped message to the right interface. This is Layer 2 forwarding inside the access switch, not subnet selection through `link-address`.

**A DHCPv6 server wants to change a client's DNS settings while keeping its address leases. Has sending RECONFIGURE delivered the new DNS value?** No. RECONFIGURE only selects the next exchange — Information-request in this case. The client asks the server again, then the Reply carries the current DNS option; existing leases remain in place unless the server separately changes them.

## Standards references

[RFC 2131: DHCPv4](https://www.rfc-editor.org/rfc/rfc2131.html), [RFC 3046: Relay Agent Information option](https://www.rfc-editor.org/rfc/rfc3046.html), [RFC 3118: Authentication for DHCP Messages](https://www.rfc-editor.org/rfc/rfc3118.html), [RFC 4030: Option 82 authentication between relays and servers](https://www.rfc-editor.org/rfc/rfc4030.html), [RFC 6221: DHCPv6 Lightweight Relay Agent](https://www.rfc-editor.org/rfc/rfc6221.html), [expired DHCPv4 Layer 2 Relay Internet-Draft](https://datatracker.ietf.org/doc/html/draft-ietf-dhc-l2ra-06), [RFC 4388: DHCPv4 Lease Query](https://www.rfc-editor.org/rfc/rfc4388.html), [RFC 6148: DHCPv4 query by Remote ID](https://www.rfc-editor.org/rfc/rfc6148.html), [RFC 5007: DHCPv6 Leasequery](https://www.rfc-editor.org/rfc/rfc5007.html), [RFC 5460: DHCPv6 Bulk Leasequery](https://www.rfc-editor.org/rfc/rfc5460.html), [RFC 6926: DHCPv4 Bulk Leasequery](https://www.rfc-editor.org/rfc/rfc6926.html), [RFC 7724: Active DHCPv4 Lease Query](https://www.rfc-editor.org/rfc/rfc7724.html), [RFC 3203: DHCPv4 FORCERENEW](https://www.rfc-editor.org/rfc/rfc3203.html), [RFC 8213: IPsec protection for relay-server hops](https://www.rfc-editor.org/rfc/rfc8213.html), [RFC 9915: current DHCPv6](https://www.rfc-editor.org/rfc/rfc9915.html), Cisco's [Catalyst 9000 DHCP Snooping guide](https://www.cisco.com/c/en/us/td/docs/switches/lan/c9000/sec-crypto/fhs-sisf/fhs-and-sisf-configuration-guide/dhcp-snooping.pdf), and Cisco's [DAI/IP Source Guard guide](https://www.cisco.com/c/en/us/support/docs/switches/lan-switch-software/222274-troubleshoot-dynamic-arp-inspection-dai.html). The Cisco documents describe specific implementations; default trust, binding fields, static IP handling, and persistence can vary by model and software.

## Read next

In IPv6, RAs, SLAAC, and DHCPv6 may all help configure one interface; next, separate which information each one provides.
