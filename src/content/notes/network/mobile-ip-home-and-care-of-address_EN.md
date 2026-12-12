---
title: "Mobile IP: home address, care-of address, and home agent"
category: "Network"
tags: ["network", "ipv4", "ipv6", "mobility", "routing", "tunnel"]
description: "Understand how Mobile IP preserves an address identity across networks, from IPv4 agent discovery to IPv6 bindings and tunnels."
updated: 2026-10-29
sources:
  - title: "Mobility Support in IPv6 (RFC 6275)"
    url: "https://www.rfc-editor.org/rfc/rfc6275.html"
  - title: "Mobile IPv6 Fast Handovers (RFC 5568)"
    url: "https://www.rfc-editor.org/rfc/rfc5568.html"
  - title: "ICMP Router Discovery Messages (RFC 1256)"
    url: "https://www.rfc-editor.org/rfc/rfc1256.html"
  - title: "IP Mobility Support for IPv4, Revised (RFC 5944)"
    url: "https://www.rfc-editor.org/rfc/rfc5944.html"
  - title: "QUIC: A UDP-Based Multiplexed and Secure Transport (RFC 9000)"
    url: "https://www.rfc-editor.org/rfc/rfc9000.html"
translationKey: "network/mobile-ip-home-and-care-of-address"
---

Ordinary routing relies on IP address prefixes. When a device moves to another network, its new address usually belongs to a new prefix; if it keeps the old address, the network may continue routing packets to its old location. **Mobile IP** addresses a specific case: a node moves among networks but wants to keep a stable address so connections can continue to identify it.

This is a specialized protocol model, not a required step in every Wi-Fi roam or cellular network change. Its core idea is simpler than the signaling details: keep one address as identity, assign another for the current location, and tell a mobility-aware router how the two relate.

## Four components and two addresses

- **Mobile Node (MN):** a device that can change its point of attachment.
- **Home Address (HoA):** a stable address associated with the home network; peers use it as the node's IP identity.
- **Care-of Address (CoA):** an address obtained on a visited network, reflecting the current network location.
- **Home Agent (HA):** a router on the home network that stores the HoA → CoA binding and helps forward packets when the node is away.

A binding is useful only if authenticated and still valid. If an attacker can forge a binding update, traffic may be redirected to an attacker-chosen location; therefore, signaling and authentication keys are important parts of the design.

## Basic method: bidirectional tunneling

When the MN moves to a visited network, it obtains a CoA and sends a binding update to the HA. The HA acknowledges and records the binding. A correspondent node (CN) sends packets to the HoA as usual; Internet routing delivers them to the home network, where the HA encapsulates them in a tunnel toward the CoA. The MN receives the encapsulated packet and processes the original. The reverse direction can also be tunneled through the HA.

Tunneling means the CN need not know that the MN moved: the original packet still targets the HoA. In return, the path may detour through the HA, adding headers and latency. Tunneling does not encrypt payloads; protecting signaling/bindings and protecting application content are separate concerns.

## Route optimization

Bidirectional tunneling works with a CN that does not understand Mobile IPv6, but it may make two nearby nodes send data by way of the HA. **Route optimization** tells the CN the current CoA so the two endpoints can send packets directly. Before accepting the binding, the CN checks that the MN can send and receive through both the HoA and CoA.

### Return Routability: two tests over two paths

The MN first registers its CoA with the HA. The HA authenticates the Binding Update with IPsec ESP, stores the HoA → CoA binding, and sends a Binding Acknowledgement. This step must happen first because the Home Test reply travels back to the HoA through the HA.

The MN then runs the **Return Routability Procedure (RRP)**. Its four messages use the IPv6 Mobility Header, with `Next Header = 135`. HoTI and CoTI can be sent at the same time; the CN answers each one at the source address from which it received the request.

| Message | Path | What is checked |
| --- | --- | --- |
| Home Test Init (`HoTI`) | From the HoA, through the HA to the CN | A random 64-bit cookie for the test at the HoA |
| Care-of Test Init (`CoTI`) | Directly from the CoA to the CN | A random 64-bit cookie for the test at the CoA |
| Home Test (`HoT`) | CN replies to the HoA; the HA forwards it to the MN | Echoed HoTI cookie, home keygen token, and the nonce index used to create the token |
| Care-of Test (`CoT`) | CN replies directly to the CoA | Echoed CoTI cookie, care-of keygen token, and the nonce index used to create the token |

The cookie lets the MN match a reply to its request; it is not an identity credential. The CN creates each keygen token from its secret `Kcn`, a nonce, and the address being tested. RFC 6275 defines them as follows:

```text
home token     = first 64 bits of HMAC-SHA1(Kcn, HoA || nonce || 0x00)
care-of token  = first 64 bits of HMAC-SHA1(Kcn, CoA || nonce || 0x01)
Kbm            = SHA-1(home token || care-of token)
```

The two tokens give the MN material to create proof that the CN can verify independently. After it has both, the MN sends a Binding Update from the CoA to the CN. The update carries the HoA (in a Home Address option), a sequence number, both nonce indices, and a 96-bit authenticator. RFC 6275 computes it as follows:

```text
Mobility Data = CoA || CN || MH Data
Authenticator = First(96, HMAC-SHA1(Kbm, Mobility Data))
```

`MH Data` is the Mobility Header content without the Authenticator field; the checksum is treated as zero while computing the MAC. The Home Address option is not directly part of this Mobility Data string, but the HoA contributes to `Kbm`, so the authenticator is bound to the HoA.

The CN uses the nonce indices to select its nonces, recreate both tokens and `Kbm`, and verify the authenticator. Only after successful verification does it create a Binding Cache entry. The CN may return a Binding Acknowledgement if the MN requested one. Before it receives an authorized update, the CN does not need to keep per-MN state.

These formulas describe the mechanism specified by RFC 6275; they should not be copied into a new protocol design. RRP checks reachability at two addresses; it does not issue a device or user identity credential. RFC 6275 says RRP protects Binding Updates from attackers unable to monitor the HA–CN path; an attacker who can monitor that path can still attack. The HA must support an IPsec ESP tunnel to protect HoTI/HoT on the MN–HA segment; when policy enables this protection, a neighbor on the current access link has a harder time inspecting that tunneled exchange. CoTI/CoT travel directly to and from the CoA, outside this tunnel. ESP does not hide tokens on the CN–HA path, encrypt application data, or create an end-to-end secure channel between the MN and CN.

### What do packets look like after the binding?

| Direction | IPv6 headers on the path | What routers and applications see |
| --- | --- | --- |
| MN → CN | Source = CoA; Destination = CN; Home Address option = HoA | Routers use the CoA, a source address valid at the current attachment. The CN processes the HoA as the logical source at the upper layer. |
| CN → MN | Source = CN; Destination = CoA; Routing Header Type 2 carries the HoA | Routers deliver to the CoA. The MN processes the Type 2 header and passes the packet upward with the HoA as the logical destination. |

The Home Address option and Type 2 Routing header let upper layers keep using the HoA as the identity while Internet routers route on the CoA that is valid at the current location. Using the CoA as the IPv6 source from MN to CN also avoids ingress filtering that might reject a packet sourced from the HoA.

Route optimization avoids the HA detour but adds signaling, Binding Cache state, extension-header processing, and a compatibility requirement at the CN. If the CN does not support it, RRP fails, or the binding expires, the MN can continue or return to bidirectional tunneling through the HA; a packet reaching the CoA alone does not mean the binding was accepted.

The idea that connection identity differs from the current network address also appears in QUIC connection migration. QUIC uses a Connection ID to identify a connection across an address change, then path validation checks the new route before moving traffic. This is a transport-layer mechanism, unlike Mobile IPv6: it does not update a Home Agent or provide a stable IPv6 address to every application.

## Which mobility messages also use ICMPv6?

Mobile IPv6 has two ICMPv6 message pairs for Home Agent discovery and home-prefix updates. They are not the Router Solicitation/Advertisement exchange used by every IPv6 host.

**Discovering a Home Agent: types `144/145`.** When a Mobile Node needs to find a suitable Home Agent — for example, after its old Home Agent changes — it sends a Home Agent Address Discovery Request, type `144`, Code `0`, to the Home-Agents anycast address for its home prefix, within the prefix-length constraints supported by this mechanism. Its source is usually the current CoA. The request carries an Identifier for matching the reply; the Home Agent sends type `145`, Code `0`, with the same Identifier and one or more unicast Home Agent addresses. The reply goes directly to the request's source, usually the CoA. The Identifier matches messages; it does not authenticate the sender by itself.

**Learning a new home prefix: types `146/147`.** When its HoA is about to expire, a node on a visited network sends a Mobile Prefix Solicitation, type `146`, to its Home Agent on the home network. The IPv6 source is the CoA; a Home Address option in Destination Options carries the HoA; and a random Identifier helps match the reply. The node must support IPsec, and the RFC recommends using it to protect the solicitation.

The Home Agent returns a Mobile Prefix Advertisement, type `147`, with the matching Identifier, Prefix Information options, and configuration flags `M/O`. The reply packet must include a Type 2 Routing Header to reach the mobile node; IPsec must be supported and is recommended. `M = 1` tells hosts to use stateful address configuration while they may still have SLAAC addresses; `O = 1` tells them to use stateful configuration for information other than addresses. Prefix Information carries the prefix to use for the HoA. So this message is not merely “the prefix changed”: before applying the update, the node must also validate the Home Agent, Identifier, and message protection.

**Preparing a handover: ICMPv6 type `154`.** Fast Mobile IPv6 tries to reduce the time spent discovering a router and preparing an address by asking before the node leaves its current access point. Router Solicitation for Proxy Advertisement (RtSolPr) uses subtype `2`, Code `0`, Hop Limit `255`, and must identify the target access point in a link-layer option. Proxy Router Advertisement (PrRtAdv) uses subtype `3` and Hop Limit `255`; it returns new router/prefix information and copies the request Identifier, or uses Identifier `0` when unsolicited. In the table below, NCoA (*New Care-of Address*) is the prospective CoA on the next network.

| PrRtAdv Code | How to read it |
| --- | --- |
| `0` | Solicited reply; use the new access-point/router information for movement detection and NCoA formation. |
| `1` | Unsolicited advertisement; if it includes a new NCoA, use it and send a Fast Binding Update immediately to start the network-initiated handover. |
| `2` | No new router information; per-access-point options state the outcome. |
| `3` | New router information is available for only some of the requested access points. |
| `4` | Unsolicited neighbor information that does not itself trigger handover. |
| `5` | Router information can help detect movement, but the node must run DHCP after attaching to the new link; traffic is temporarily forwarded using the old CoA (PCoA). |

For example, while still connected through access point A, the node can ask for information about B. PrRtAdv may return B's prefix and router so the node can prepare an address before moving. This reduces some IP-layer work after the link changes; it cannot remove radio/link switching time and works only when the nodes and routers support Fast Mobile IPv6.

## How does Mobile IPv4 discover mobility agents with ICMPv4?

Mobile IPv4 extends Router Discovery instead of defining a completely separate discovery exchange. An ICMPv4 Router Advertisement, type `9`, may carry a **Mobility Agent Advertisement Extension**, type `16`; with this extension, the message also advertises mobility-agent services. An Agent Advertisement has TTL `1`, so it stays on the current link. If a node has not heard a periodic advertisement, it can send an Agent Solicitation — the same format as an ICMPv4 Router Solicitation, type `10`, also with TTL limited to `1` and destination `224.0.0.11`, the Mobile Agents multicast group.

The base Router Advertisement includes a Code, router-address entries, preferences, and a `Lifetime`. Code `0` means the mobility agent also handles ordinary IP traffic as a router; Code `16` means it does not route ordinary traffic, although a Foreign Agent must still forward traffic from a registered Mobile Node to a default router. In an Agent Advertisement, the number of router addresses in this base portion may be `0`, so not every such message proposes a default router. When entries are present, `Num Addrs` counts them, `Addr Entry Size` gives the entry length in 32-bit words (`2` in the RFC 1256 format), and each entry pairs an IPv4 address with a signed 32-bit preference; larger values are preferred. `Lifetime` is the number of seconds a host keeps the advertised router addresses in its list.

Type `16` carries a `Length`, sequence number, `Registration Lifetime`, service flags, and zero or more care-of addresses. The sequence number counts Agent Advertisements sent since the agent was initialized; `Length` is six fixed bytes plus four bytes per care-of address. `Registration Lifetime` is the longest duration the agent will accept in a registration request; `0xffff` means infinity. It differs from the Router Advertisement `Lifetime`: one timer says how long router/agent discovery remains valid, while the other limits a Mobile IPv4 registration.

The flags advertise what the agent supports: `H` means Home Agent, `F` means Foreign Agent, `B` says a Foreign Agent is busy and will not accept new registrations, and `R` requires registration through a Foreign Agent even when the node has a co-located CoA. `M` and `G` advertise support for receiving Minimal Encapsulation and GRE tunnels; `T` means reverse tunneling, `U` means UDP tunneling, `X` means Registration Revocation, and `I` means Regional Registration. The `r` and reserved bits must be sent as `0`. If `F` is set, the extension must include at least one care-of address. A busy Foreign Agent continues advertising so already-registered nodes know that it is still present.

The optional Prefix-Lengths Extension, type `19`, adds one prefix-length byte for each router address in the base Router Advertisement, in the same order; its `Length` equals the number of those addresses. These bytes do **not** describe the care-of addresses in type `16`. A Mobile Node can compare prefixes to detect that it has moved to another subnet, but it should use this method only when the extension is available at both the old and new locations. With a co-located CoA, the node must also know the prefix of its current CoA. Missing data is not proof that a move occurred.

Here is a simple way to keep the two timers separate: an agent sends a Router Advertisement with `Lifetime = 1800` seconds and `Registration Lifetime = 3600` seconds. If no newer advertisement arrives after 1800 seconds, the host expires its agent/router information; 3600 seconds says only that the agent accepts a registration lasting up to one hour. These timers track different state.

An Agent Advertisement tells a node what services an agent claims to offer on the link; it does not authenticate the agent by itself. TTL `1` confines the message to the local link but does not stop another device on that link from impersonating a router or agent. Registration with the Home Agent is a separate step with its own authentication requirement. A type `16` advertisement alone is therefore not sufficient proof of the sender's identity.

## Reasoning from a diagram or packet capture

1. Ask whether the outer IP header targets the **HoA** or the **CoA**.
2. If there is encapsulation, separate the outer header (routing to the current location) from the original IP packet (end-to-end identity).
3. Check binding updates/acknowledgments and authentication; receiving a packet at the CoA is not sufficient proof of identity.
4. Compare the HA path with direct optimization to see the trade-off among compatibility, latency, and signaling.

The idea of separating “identity address” from “location address” appears in many network designs. Do not infer that applications see the tunnel, that Mobile IP preserves every TCP session by itself, or that every roaming method uses HoA/CoA.

## Summary

- HoA preserves IP identity; CoA indicates current network location.
- The HA stores the binding and can tunnel packets between the home network and CoA.
- Bidirectional tunneling works with peers that do not support mobility but may create a detour.
- RRP checks reachability at both the HoA and CoA; the CN accepts a Binding Update only with a valid MAC based on both tokens.
- Route optimization uses the CoA in the outer address fields but keeps the HoA for upper layers through extension headers.
- If RRP or the binding cannot be used, the HA tunnel remains a fallback; RRP does not replace data encryption or device identity.
- Tunneling, signaling authentication, and application-data encryption are separate functions.

## Check your understanding

**Does the HoA automatically become an address in the new subnet when an MN moves?** No. The CoA reflects the new network; the HA keeps the association with the HoA.

**Does tunneling through the HA encrypt data by itself?** No. Encapsulation creates a forwarding path; confidentiality needs separate encryption.

**Is route optimization always shorter when enabled?** It may avoid an HA detour, but depends on topology, binding, and peer support.

**The CN has received Care-of Test but not Home Test. Should it accept the Binding Update?** No. One token only proves the path to the CoA; the CN needs both tokens to check that the MN received replies through the HoA and CoA.

**Does RRP prove the device is the rightful owner under a user identity?** No. It checks the ability to send and receive through the addresses; an attacker who can observe the required path can still attack.

**An Agent Advertisement has type `16` with `F = 1` and `B = 1`. What does that tell the node?** It advertises Foreign Agent service but also says the agent is busy, so a new node should not expect to register there. The extension's `Registration Lifetime` does not replace the Router Advertisement `Lifetime`: one limits a registration, the other controls how long router/agent discovery remains in the list.

**A Mobile Prefix Advertisement, type `147`, has `M = 1`, `O = 0` and an Identifier matching the solicitation. What should the node infer?** It may treat this as a matching reply and process Prefix Information after checking the Home Agent source and Type 2 Routing Header; IPsec is recommended to protect the exchange. `M = 1` calls for stateful address configuration but does not itself say to turn SLAAC off; `O = 0` does not request stateful configuration for other information.

## Read next

Ordinary routing still forwards packets hop by hop using route tables and next hops; see [Routing and next hops](/en/notes/network/routing-next-hop-and-gateway/).
