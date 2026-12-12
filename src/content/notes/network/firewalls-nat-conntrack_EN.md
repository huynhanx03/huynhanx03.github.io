---
title: "Firewalls, NAT, and Connection Tracking"
category: "Network"
tags: ["network", "firewall", "nat", "conntrack"]
description: "Trace packets through firewalls and NAT to understand policy, mappings, conntrack, traversal, and troubleshooting."
updated: 2026-10-29
translationKey: "network/firewalls-nat-conntrack"
---

Think of an edge router as a controlled gateway. A firewall decides which packets may pass. NAT changes addresses or ports so packets can cross between address realms. Connection tracking (conntrack) remembers flows so the firewall can recognize packets in both directions. One device may perform all three jobs, but each answers a different question.

For example, a laptop on a home network opens an HTTPS connection to an external server. The firewall decides whether to allow the new flow; NAT may change the source address so the server can reply to the router; conntrack preserves the relationship between the two packet directions. Following these steps explains why “NAT is enabled” says little by itself about security policy.

## First, separate the three roles

| Mechanism | Question it answers | What it does not do by itself |
| --- | --- | --- |
| **Firewall** | Which packets may reach a host, leave it, or pass through a router? | It does not encrypt data or patch applications. |
| **NAT** | Which address or port must change for packets to cross address realms? | It does not authenticate users or define a complete firewall policy. |
| **Conntrack** | Which flow and direction does this packet belong to, and which mapping exists? | It does not decide whether a flow is trustworthy. |

A firewall can filter at several layers. Rules may match interfaces, source/destination addresses, protocols, ports, TCP flags, conntrack state, and direction. An application-layer proxy goes further: it terminates a client connection and creates another connection to the server. A proxy can understand application requests; a packet-forwarding firewall usually does not terminate the connection.

## A firewall decides along the packet path

For a packet passing through a Linux router, the basic path is: packet enters an interface → `prerouting` hook → route lookup → `input` hook if the router is the destination, or `forward` if the packet crosses the router → `postrouting` hook → packet leaves an interface. A packet created by the router itself goes through `output` and then `postrouting`. DNAT can change the destination before route lookup, so a packet originally aimed at the router can be routed through `forward` to an internal host.

A **stateless** firewall evaluates each packet independently. To allow a request and its reply, rules must describe both directions precisely enough. A **stateful** firewall uses conntrack to recognize replies belonging to an allowed flow. On Linux, nftables can match conntrack labels such as `new`, `established`, `related`, and `invalid`; these are conntrack classifications, not assurances that an application is safe.

- `new`: conntrack is handling a new flow or has not seen enough bidirectional traffic yet.
- `established`: the packet belongs to a flow conntrack recognizes as having traffic in both directions.
- `related`: the packet belongs to a flow associated with a known one, such as some ICMP errors; some protocols require an explicitly configured helper.
- `invalid`: the packet does not match state that conntrack can accept.

Conntrack labels are not TCP state-machine states. UDP has no handshake or FIN, but conntrack can still create an entry from its tuple and remove it after a timeout. A packet marked `established` is not encrypted or authenticated by that label; the flow is simply recognized in the state table.

Rules are often applied across network zones. Inside, outside, server, and DMZ zones need explicit allowed paths. Rule order, hook, and default policy all matter: an early broad rule can make a later narrow rule ineffective. Identify whether traffic targets the router (`input`), originates from the router (`output`), or crosses it (`forward`) before reading or writing policy.

## NAT keeps a mapping between two tuples

A TCP connection is identified by the addresses and ports at both ends. Suppose a laptop at `10.20.0.25:53120` connects to a server at `198.51.100.40:443`. The router has Internet address `203.0.113.8` and chooses external port `41007`:

| Observation point | Source | Destination |
| --- | --- | --- |
| Before NAT, on the LAN side | `10.20.0.25:53120` | `198.51.100.40:443` |
| After source NAT, on the Internet side | `203.0.113.8:41007` | `198.51.100.40:443` |
| Reply before the router reverses translation | `198.51.100.40:443` | `203.0.113.8:41007` |
| Reply after the router reverses translation | `198.51.100.40:443` | `10.20.0.25:53120` |

The router stores a mapping so it can recognize the reply. If external port `53120` is already used by a conflicting flow, NAT may choose another external port. For the first packet, NAT matches a rule and creates a mapping; subsequent packets in that flow use the mapping instead of making the decision from scratch. When an address or port changes, related checksums must also be handled consistently.

Two common forms are:

- **Basic NAT:** changes IP addresses, often mapping an internal address pool to an external pool; the number of external addresses limits how many hosts can use it at once.
- **NAPT/PAT:** changes addresses and may change ports, allowing multiple hosts to share an external address.

In IPv4 networks, common private address ranges are `10.0.0.0/8`, `172.16.0.0/12`, and `192.168.0.0/16`. They are not routed as public Internet addresses; an edge router commonly uses NAPT so hosts in these ranges can reach public services.

Source NAT changes a source address as traffic leaves; `masquerade` commonly selects the outgoing interface's address. Destination NAT (DNAT) changes a destination, often to forward an inbound connection to an internal service. Port forwarding is a preconfigured DNAT mapping; it intentionally opens an inbound path and needs a matching firewall rule. Hairpin NAT lets an internal client reach an internal service through its external address, but must be configured and checked for the specific router.

### Hairpin NAT: reach a LAN service through its public address

If the client knows the server's private address and policy allows it, two hosts on the same subnet can connect directly. Hairpin NAT helps when the client knows only the public endpoint, for example because it uses the same domain name inside and outside the home. Suppose the gateway has address `203.0.113.8` and a port-forward from `203.0.113.8:443` to `192.168.1.20:8443`; client `192.168.1.10:53000` calls that public endpoint.

| Step | Source | Destination | What happens |
| --- | --- | --- | --- |
| Client sends to the endpoint it knows | `192.168.1.10:53000` | `203.0.113.8:443` | The packet returns to the gateway even though the client is on the LAN. |
| Gateway hairpins the packet into the LAN | `203.0.113.8:62000` | `192.168.1.20:8443` | The gateway translates the destination using the port-forward and translates the source to an external endpoint representing the client. `62000` is illustrative; the router chooses the actual mapping. |
| Server replies to the gateway | `192.168.1.20:8443` | `203.0.113.8:62000` | The server sends its reply to the source address it just observed. |
| Gateway translates the reply for the client | `203.0.113.8:443` | `192.168.1.10:53000` | The client receives a reply from the same public endpoint it called. |

Translating both source and destination sends the reply back through the gateway, where conntrack still knows the two-way mapping. If the gateway translates only the destination and leaves source `192.168.1.10:53000` unchanged, a same-subnet server may reply directly to the client. The client then sees a packet from `192.168.1.20:8443`, not the endpoint `203.0.113.8:443` used to open the TCP connection; a connected UDP socket may also reject a reply from a different peer. This is why hairpinning concerns the source address and port as well as DNAT.

For unicast UDP, [RFC 4787 §6](https://www.rfc-editor.org/rfc/rfc4787.html#section-6) requires NATs to support hairpinning and use the external source address and port; [RFC 5382 §7.2](https://www.rfc-editor.org/rfc/rfc5382.html#section-7.2) sets the corresponding requirement for TCP. These are NAT behavior requirements; they do not mean that every older router or local configuration has the feature enabled. Another option is split-horizon DNS: an internal DNS server returns the server's private address to LAN clients. This avoids hairpinning but requires the inside and outside DNS answers to stay consistent.

Publishing a service requires checking the whole path: the application listens on the intended address and port; the edge gateway has a reachable address or an upstream gateway provides an inbound path; NAT maps traffic to the internal host; and gateway policy permits it. PCP, NAT-PMP, and UPnP IGD let an application ask a gateway to create a mapping instead of requiring a user to enter every rule manually. They do so in different ways:

| Mechanism | How a client finds the gateway and requests a mapping | Scope, lifetime, and limits |
| --- | --- | --- |
| **PCP** | Sends a request to a PCP gateway; the `MAP` operation requests a mapping, and the gateway returns the actual external address/port and lifetime. | RFC 6887 is an IETF standard that builds on NAT-PMP experience. It supports NAT, firewalls, and CGNs, and handles IPv4/IPv6. Mappings have finite leases that the client must renew. The `THIRD_PARTY` option lets an authorized client manage a mapping for another host; CPE should prohibit it by default. |
| **NAT-PMP** | The client sends UDP to port `5351` of its DHCP-learned default gateway; there is no separate service-discovery step. It can query the external IPv4 address or request a TCP/UDP mapping for its own source address. If the requested external port is unavailable, the gateway may assign another; the client must publish the port in the response. | RFC 6886 is Informational, not an Internet Standards Track specification; PCP is its standardized successor. The recommended mapping lease is `7200` seconds, and a client should begin renewal halfway through it. It was designed for a home network with one gateway and does not create mappings for another host. Responses include the time since the gateway started; UDP multicast notifications to `224.0.0.1:5350` report an external-address change or possible state loss so clients can recreate leases. Administrators should also have a way to disable NAT-PMP. |
| **UPnP IGD** | An application controlling the gateway (a control point) discovers it with the Simple Service Discovery Protocol (SSDP), reads its service description, then calls SOAP/XML actions in `WANIPConnection`, such as `AddPortMapping`. GENA can send event notifications. `AddAnyPortMapping` in IGD:2 lets the gateway choose a free port and return it. | This is a broader device-control framework, not only a port-opening protocol. An entry can include the protocol, external/internal ports, target host, and a lease; the IGD:2 service template recommends a `3600`-second lease. IGD:2 also defines `WANIPv6FirewallControl` for IPv6 pinholes. Capabilities and access controls depend on the gateway's version and services. |

> **Source check:** the final sentence on printed page 339 of *TCP/IP Illustrated* reverses the client/server and multicast-notification ports used in the preceding sentence. RFC 6886 specifies client requests to UDP `5351` and gateway notifications to `224.0.0.1:5350`; this section follows the RFC.

None of these protocols makes a granted mapping proof that a service is reachable: the application must be listening, every upstream gateway must provide a path, the external address must accept connections, and policy must allow the traffic. When a lease expires, the inbound path may disappear; clients should track the actual port, lifetime, owner, renewal, and deletion of mappings they no longer need. NAT-PMP accepts requests only from the LAN side and maps for the requesting host, but a compromised LAN device can still expose its own service. UPnP IGD:2 requires services to be exposed only over the LAN and rejects requests from the WAN; it recommends `DeviceProtection` for authentication and authorization. A LAN-only control interface does not make every LAN device trustworthy. PCP also needs explicit policy for `THIRD_PARTY` and mapping quotas.

If the public address changes, **Dynamic DNS (DDNS)** updates a domain name to point to the new address. DDNS updates only the name record: it does not create port forwarding, turn a CGN address into a directly reachable address, or bypass a firewall. If a name resolves correctly but connections still fail, check the mapping, route, policy, and each NAT layer separately.

NAT may need to handle ICMP errors containing part of the packet that caused the error, fragments without enough port information, and tunnels. Protocols that embed addresses or ports in payloads may need a protocol-aware gateway, but payload rewriting adds complexity and may not keep pace with application-layer encryption. Applications should therefore avoid relying on NAT rewriting content inside packets.

TCP gives NAT a handshake and closing packets to observe, but a NAT timeout is still the timeout of the device tracking the flow; do not confuse it with the TCP state machines at the endpoints. UDP has no handshake to announce that a flow has ended, so UDP mappings are commonly removed after an idle interval. A real-time application may need keepalives based on measured timeouts, but overly frequent keepalives add traffic and still cannot guarantee every NAT will retain a mapping forever. NAT may translate identifiers in ICMP queries; an ICMP error also needs its quoted packet addresses adjusted so the endpoint can identify the failed flow.

Not every protocol is translated like TCP/UDP. DCCP and SCTP have their own semantics; SCTP can also advertise multiple addresses in an association. If an application uses a protocol or embedded address the middlebox does not understand, check the specific device's support instead of assuming NAT will handle it.

Multicast is not unicast with a different destination address. A unicast NAT mapping does not create **membership** (a receiver reporting that it wants a group) or a multicast distribution tree. In a simple tree, an **IGMP/MLD proxy** can aggregate membership from downstream branches and report it upstream; RFC 4605 limits this mechanism to a configured tree within one administrative domain. More complex, multi-path, or multi-domain topologies need multicast routing. **IGMP/MLD snooping** on a switch only optimizes multicast frame forwarding within a VLAN; it does not replace a router or build an L3 tree. Read [Broadcast, multicast, and IGMP/MLD](/en/notes/network/ip-multicast-broadcast/) and [Multicast membership: IGMP, MLD, and snooping](/en/notes/network/multicast-membership-igmp-mld/) to follow group state and forwarding paths.

## Mapping and filtering are separate decisions

**Mapping** describes how NAT allocates and reuses an external address/port for outgoing packets. **Filtering** decides which outside endpoints may send packets back through that mapping. These properties can be combined in different ways; seeing a stable mapping is not enough to know which outside endpoints will be accepted.

Mapping can be classified by which remote information NAT uses: **endpoint-independent** reuses a mapping when the remote endpoint changes; **address-dependent** depends on the remote IP; **address-and-port-dependent** depends on both remote IP and port. Filtering has similar independence levels: after a mapping exists, NAT may allow any source to reach it, only an IP address the host contacted before, or only the exact IP/port pair it contacted. Mapping and filtering are separate dimensions; a device can combine them in different ways.

### A mapping can change when a socket sends to a different destination

Keep the same UDP socket, `10.0.0.8:5000`. When it sends to STUN server `198.51.100.20:3478`, the NAT exposes external endpoint `203.0.113.8:62000`. If that socket then sends to peer `198.51.100.30:5000`, the mapping type describes when the NAT reuses the external endpoint:

| Mapping type | When is the external endpoint reused? | In this example |
| --- | --- | --- |
| **Endpoint-independent** | For the same source IP/port and transport, regardless of remote IP/port. | The NAT reuses `203.0.113.8:62000`. |
| **Address-dependent** | The remote IP must match; the remote port may differ. | The STUN server and peer have different IPs, so the old mapping is not reused. |
| **Address-and-port-dependent** | Both the remote IP and remote port must match. | The peer endpoint differs from the STUN server, so the old mapping is not reused. |

For UDP, [RFC 4787 §4.1](https://www.rfc-editor.org/rfc/rfc4787.html#section-4.1) requires endpoint-independent mapping; [RFC 5382 §4.1](https://www.rfc-editor.org/rfc/rfc5382.html#section-4.1) sets the corresponding requirement for TCP. [RFC 7857 §§3–5](https://www.rfc-editor.org/rfc/rfc7857.html#section-3) clarifies external-port overlap, address-pool pairing, and that EIM is protocol-dependent by default. These are standards requirements, not proof that a deployed device conforms. STUN reveals the endpoint seen by one particular server; a mapping observed on the path to STUN does not replace an ICE check to the peer. Even if two observations show the same external endpoint, that does not say which outside hosts may send packets through it; that is filtering.

A NAT also needs to choose a public IP and port when multiple mappings exist:

| Decision | Meaning | Limit to remember |
| --- | --- | --- |
| **Paired address pool** | Flows from the same internal host generally use the same external IP; `arbitrary` pooling may select different external IPs across flows. | RFC 4787 recommends `paired`. If the paired IP runs out of ports, RFC 7857 says the NAT should drop new sessions from that host; an optional setting may let it use another external IP (`soft-APP`), trading pairing consistency for service continuity. |
| **Port preservation** | The NAT keeps the original source port when it is available. | A collision may force a different port. RFC 4787 prohibits **port overloading**: assigning the same external IP/port to two flows that cannot be distinguished from outside. The application must use the mapping it actually learns. |
| **Reuse one external port across flows** | RFC 7857 permits an optional NAT44 behavior that uses one external port for flows to different endpoints if it tracks the full 5-tuple. | This is not port overloading: the destination address/port distinguishes the flows. Two flows with the same protocol and same externally visible full tuple still cannot be distinguished. |
| **Port parity** | Preserve whether the source port is even or odd. | RFC 4787 recommends this but does not require it; RFC 7857 allows dynamic mappings to disable automatic parity preservation. Applications should negotiate the actual endpoint instead of inferring a port from parity. |

For example, two hosts, `10.0.0.8:5000` and `10.0.0.9:5000`, both send UDP to `198.51.100.20:3478`. If the NAT has public IP `203.0.113.8` and preserves port 5000 for both, the server sees the same source tuple, `203.0.113.8:5000`; replies from that server also have the same external destination tuple, so the NAT cannot tell which host should receive them. It must choose another external port, choose another public IP if the pool allows it, or reject the new mapping. Preserving a port must not make replies ambiguous.

Therefore, an external port need not equal the internal source port, and it need not be different for every destination. To classify a device, keep the transport and socket fixed, change one part of the remote endpoint at a time, and observe both mapping and filtering; a single result may also be affected by a collision or address-allocation policy.

### A dynamic UDP mapping can expire

A mapping created by traffic is usually retained only for an interval with no packets traversing it. For unicast UDP, [RFC 4787 §§4.3–4.3.1](https://www.rfc-editor.org/rfc/rfc4787.html#section-4.3) requires an idle timer of at least two minutes, except for shorter timers configured for a known application on a well-known destination port; it recommends a default of at least five minutes. Outbound packets must refresh the timer. A NAT may also refresh it for inbound packets, but that is optional. These values are requirements and recommendations for UDP NAT behavior within the RFC's scope; they do not guarantee the timeout used by a particular router, firewall, or every NAT layer on a path.

A trace separates refreshing state from merely observing a packet:

1. At `t=0`, the host sends UDP traffic outward; the NAT creates mapping `M` and starts idle timer `T`.
2. Before expiry, another outbound UDP packet refreshes `M`, so the deadline moves forward from that packet.
3. An outside packet that a separate security policy drops should not keep the mapping alive. For endpoint-independent filtering, [RFC 7857 §7](https://www.rfc-editor.org/rfc/rfc7857.html#section-7) says such a packet should not refresh the mapping; otherwise, an outside sender could keep state alive by sending periodically.
4. If no outbound traffic or accepted refresh occurs before the timer expires, the mapping may disappear. A later reply then has no translation path back to the original host.

An application can send outbound keepalives before an observed timeout, while accounting for traffic, mobile-battery use, and state-table cost. Each NAT on the path has its own timer, so keeping state on the home router does not guarantee that a carrier NAT keeps it too. Do not equate a UDP mapping idle timer with a PCP/NAT-PMP/UPnP lease or a conntrack timeout: different mechanisms manage them, and each must be checked separately.

Some documentation and interfaces group several behaviors under the label “symmetric NAT.” That label does not specify mapping and filtering separately. When troubleshooting, observe both. Also, “no NAT” does not mean “all inbound connections are allowed”: a firewall can block a packet regardless of whether its address is translated.

## Connecting peers through NAT: ICE coordinates the paths

STUN reports which source address a server sees; it does not open a port or prove that a peer can reach that address. ICE exchanges candidates and checks each pair. If direct connectivity fails, TURN forwards packets through an allocation with its own permissions and refresh deadlines. Signaling only exchanges information between peers; it does not replace the data path.

The companion note [NAT Traversal: STUN Checks, ICE Selection, and TURN Relaying](/en/notes/network/nat-traversal-stun-turn-ice/) walks through candidates, STUN messages, TURN allocations/permissions/channels, and the ICE checklist.

## One public address may belong to the carrier

With **carrier-grade NAT (CGNAT)**, the provider translates addresses beyond the customer's router too. A home router may show a WAN address that is not globally routable; in that case, port forwarding on the home router alone may not accept connections from the Internet. The `100.64.0.0/10` range is reserved as shared address space between providers and customers. To troubleshoot, compare the router's WAN address with the address observed by an external service, then determine how many NAT layers exist.

### A CGN must balance ports, fairness, and traceability

At home, NAT usually shares one public address among a few devices. A CGN does the same at provider scale: many subscribers share a public IPv4 pool, so each mapping competes for a finite **external IPv4 address + external port** pair. TCP and UDP have separate port spaces. Real capacity is not simply the number of ports multiplied by the number of subscribers; it also depends on the number of public addresses, reserved ports, mapping reuse rules, per-subscriber limits, timeouts, and concurrent flows.

A first-order estimate for the number of **external endpoints** one protocol can allocate is:

```text
external endpoints ≈ public IPv4 addresses × allocatable ports per IPv4 address
```

This is not the maximum number of TCP/UDP sessions. If a NAT policy reuses one external endpoint for multiple remote endpoints, one address/port can serve multiple sessions; conversely, state memory, quotas, filtering, traffic mix, or mapping-allocation rate may become the limit first. Planning needs headroom for peak load, reserved ports, the hold period after a port is released, uneven subscriber usage, and mapping-reuse rules. RFC 6888 recommends that a CGN wait at least 120 seconds before reallocating a released external port, subject to the exceptions in that RFC; check how a particular device applies this rule. Capacity therefore also depends on how many ports remain held after flows end. Track both **open mappings** and the **rate of new mappings**: a state table may still have room while port allocation or logging falls behind.

An example in RFC 7422 shows the trade-offs of block allocation. With ports below `1024` reserved and a configured sharing ratio of `1:16` (14 inside addresses plus a dynamic-pool factor `D=2`), `65,536 − 1,024 = 64,512` ports remain per protocol. An even split gives each inside subscriber address a fixed block of `64,512 / 16 = 4,032` ports; the unassigned portion becomes an 8,064-port dynamic pool. In that example, the configured maximum is `5,040` ports per subscriber, so one subscriber can receive at most `1,008` additional dynamic ports. Fixed blocks let an operator infer a subscriber from the outside IP/port and configuration, reducing per-connection logging, but a low-volume subscriber still holds its reserved share. A dynamic pool lets a subscriber exceed its base allocation, but each dynamic block must be logged and may create bursts of control-plane work. These figures illustrate that design; they are not a recommendation for every CGN.

Port allocation has to balance three goals: use ports efficiently, limit log volume, and make port numbers hard to guess. Optimizing one can hurt another. Larger fixed blocks reduce logging events but may waste capacity; blocks that are too small increase churn and logs; predictable ranges may make subscribers easier to attack. Static blocks and dynamic allocation can coexist: reserve a base share, then allocate more to subscribers who need it.

If a provider needs to trace a shared public address, the data used for correlation commonly includes the **transport protocol, subscriber identifier, external source IPv4 address, external source port, and timestamp**. RFC 6888 lists these fields for information; it does not make them a mandatory requirement. The identifier may be the subscriber's inside address or the B4's IPv6 endpoint in DS-Lite; DHCP/PPP or session-assignment records are then needed to identify who used that address/endpoint at the time. RFC 6888 recommends not logging destination addresses/ports unless there is an administrative reason; destination logs increase privacy risk and storage volume. RFC 6302 recommends that Internet-facing servers log source address, source port, and a UTC timestamp accurate to the second from a traceable time source; log the transport protocol and destination port when needed to distinguish multiple transports/ports.

Timestamp accuracy, retention under the applicable policy, access control, integrity, log synchronization across failover, and handling delayed exports all affect whether attribution succeeds. These are provider operations and data-governance concerns; they do not change packet translation behavior.

When a CGN cannot create a new mapping because of resource limits or a quota, RFC 6888 requires it to drop the packet that would open the flow, recommends sending an ICMP error and notifying the management system when configured, and forbids evicting active mappings just to make room. Useful telemetry therefore includes port utilization by pool/protocol, failed mapping allocations, per-subscriber quotas, allocated blocks, log-export rate, and missing/late logs—not only total connection count.

IPv6 commonly routes a global prefix to hosts without NAPT. A firewall still needs policy for traffic to those hosts: a global address does not mean a host should accept every new connection.

Some IPv6-only networks still need access to IPv4 services:

- **NAT64/DNS64:** DNS64 synthesizes AAAA records from A records; NAT64 translates packets between IPv6 and IPv4. An application that uses an IPv4 literal or an incompatible DNS path may not work through this route.
- **464XLAT:** a client-side CLAT translates IPv4 traffic to IPv6; a provider-side PLAT/NAT64 translates it again to reach an IPv4 service. This supports IPv4-only applications over an IPv6-only access path.
- **DS-Lite:** a customer gateway tunnels IPv4 traffic over IPv6 to a provider gateway that performs shared NAT.

These provide connectivity between IP versions; they do not replace firewall policy. The note [NAT64 and DNS64: Connecting IPv6 to IPv4 Services](/en/notes/network/nat64-dns64-translation/) traces DNS synthesis, packet translation, state, ICMP, and compatibility limits step by step.

## Conntrack is a limited resource

Each tracked flow consumes an entry, memory, and processing. Many short connections, scans, heavy UDP traffic, or long timeouts can push the conntrack table toward capacity. New connections may then fail even while the interface is working. Timeouts depend on the kernel, router, protocol, and configuration; one value does not fit every environment.

On Linux, start with `nft list ruleset` for policy and counters, `conntrack -L` for current flows, and `conntrack -E` for events. Compare `net.netfilter.nf_conntrack_count` with `net.netfilter.nf_conntrack_max`. For a packet trace, enable tracing only for the relevant traffic and inspect `nft monitor trace`; do not leave tracing enabled for the entire network longer than needed.

When a flow fails, record its tuple on both sides of the firewall, then check the route, matching rule, conntrack entry, counters/drop logs, and packet captures on ingress and egress. Change timeouts or table limits only after identifying the cause and checking the memory impact.

## Misconfiguration can turn a gateway into an unexpected path

Firewalls often fail because the active ruleset no longer reflects current intent. For example, an overly broad source-NAT or `masquerade` rule can rewrite the source of packets forwarded from the Internet, so an internal host sees the gateway's address instead. If a `forward` rule also permits those packets, NAT has hidden the source address without authenticating the sender. Apply source NAT only to the intended traffic from a trusted zone toward the outside; constrain source, destination, protocol, and direction independently in the `forward` policy.

Port forwarding is an intentional hole. When a service is retired, its mapping may remain as an inbound path; meanwhile, the active configuration may differ from the file an operator just edited. Some devices replace the entire ruleset when loading it; others add new rules to the existing set. Inspect the **active ruleset**, check counters or traces for real packets, and track each mapping's owner, purpose, and expiry date. Before loading a change, learn how the device applies configuration and prepare a rollback. The note [Linux firewalls: nftables, chains, and connection state](/en/notes/network/linux-firewall-nftables/) explains how to inspect and trace the active ruleset.

Fragments expose a limit of port-based filtering. A fragment with offset zero carries the start of the TCP/UDP header; the firewall can read the port only if the required header bytes are present. Later fragments do not carry the transport header, so an L4 rule has no port to match. Depending on its implementation, a firewall can keep state to associate fragments with a flow or wait for enough fragments to reassemble a datagram; both approaches consume memory and time. If the first fragment arrives late or is lost, later fragments cannot yet be confidently assigned to a service. Dropping every unidentified fragment can break legitimate traffic; passing them without equivalent policy can create a filtering gap, depending on the device. Follow the system's fragment rules, bound queue resources, and check both IPv4 and IPv6 paths. The note [IP packet fragmentation and forwarding](/en/notes/network/ip-packet-forwarding-fragmentation/) explains offsets, arrival order, and reassembly; [NAT64 and DNS64](/en/notes/network/nat64-dns64-translation/) covers translator fragment state separately.

## Design policy and verify changes

1. Draw the required flow: source, destination, protocol, port, interface, and direction.
2. Write rules for the correct zone and hook; expose only required services. For an internal service, verify both DNAT and the `forward` allow rule.
3. Allow replies for tracked flows; decide separately how to handle `related` traffic and ICMP needed for errors and path MTU discovery.
4. Check IPv4 and IPv6 together. A rule covering one address family can make policy differ across the two paths.
5. Before a remote firewall change, preserve management access, validate the configuration, prepare a timed rollback, and verify from a new connection.
6. Review DNAT/PCP mappings by owner and expiry; compare the intended configuration with the active ruleset after loading it.
7. Monitor counters, rate-limited logs, and conntrack resources after deployment; use traces or test cases to confirm behavior for the fragment types the system needs to support.

A firewall cannot make an exposed application safe if it is unpatched, does not authenticate correctly, or fails to encrypt sensitive data. NAT does not hide traffic from the router, provider, or destination service; it is not encryption.

## Summary

- A firewall decides which packets pass; NAT translates addresses/ports; conntrack remembers flows. Do not infer one mechanism's job from another's name.
- NAT keeps a two-way mapping, while filtering separately decides which outside packets are accepted.
- Mapping may depend on the remote IP/port; the external port may change with pooling or collisions.
- STUN discovers/checks addresses, ICE selects candidates, and TURN relays when direct connectivity fails.
- A public service needs a listener, a route, a mapping, and policy; DDNS keeps a name pointed at an address, while PCP requests a time-limited mapping.
- Broad NAT rules, forgotten port forwards, or a live ruleset that differs from its source configuration can create an unintended path; fragments make the limits of port filtering visible.
- A CGN shares both external IPv4 addresses and ports; capacity depends on concurrent mappings, post-release port holds, quotas, and allocation/logging rates.
- IPv6 still needs a firewall even without NAPT.
- Conntrack has timeouts and resource limits; inspect state and counters before changing configuration.

## Check your understanding

**A laptop at `10.20.0.25:53120` is translated to `203.0.113.8:41007`. Where is the reply addressed before reverse translation?** `203.0.113.8:41007`; the mapping tells the router to send it to `10.20.0.25:53120`.

**Does an outbound mapping mean every Internet host can send packets through it?** No. Mapping and filtering are separate behaviors.

**The same UDP socket sees `203.0.113.8:62000` when it sends to a STUN server and a peer. What does that prove?** Only that these two observations used the same mapping; it does not prove that every destination will use it, that filtering will admit the peer, or that the device always has endpoint-independent mapping. ICE still has to check the actual candidate pair.

**The client and server are on the same LAN, and the client calls the public address forwarded to the server. Why might DNAT alone be insufficient?** If the same-subnet server replies directly to the client, the reply can bypass the gateway and carry the server's private address as its source, not the public endpoint the client called. Hairpin NAT keeps the reply path through the gateway and translates both sides of the mapping; split-horizon DNS can avoid hairpinning if the client uses the correct private address.

**A STUN server returns a public address. Can two peers certainly connect directly?** No. ICE must check candidate pairs; TURN relays when NAT or firewall policy blocks direct connectivity.

**If an IPv6 host has a global address and does not need NAT, can its firewall be removed?** No. Being routable does not mean policy should allow incoming connections.

**Is raising `nf_conntrack_max` always the fix for a full table?** No. Confirm the table is full, find what creates the flows, and check the memory budget before changing the limit.

**Why is a public IP alone insufficient to identify a subscriber in a CGN abuse report?** Many subscribers share that address. At minimum, the source port, protocol, and timestamp are needed to find the mapping, then correlate the subscriber identifier with the address/session record from that time.

**Does assigning each subscriber a fixed port block always use the pool most efficiently?** No. It reduces per-mapping logs and makes reverse lookup easier, but ports reserved for low-volume subscribers may sit unused while others need more. A dynamic pool improves sharing efficiency but adds logs and operational work.

**An application updated DDNS successfully, but outside users still cannot connect. What else should be checked?** The name points to the current address only. Check whether the service is listening, whether the gateway and upstream have a route to that address, whether the mapping is still active, and whether the firewall permits the flow. If the address is behind a CGN and the provider supplies no mapping path or relay, DDNS cannot open the inbound path by itself.

**A gateway granted a mapping through PCP/NAT-PMP/UPnP IGD. Does that prove an outside client can connect?** No. The client must use the port and lifetime the gateway returned; the application must be listening, the mapping must still be active, any upstream NAT must also provide a path, and the firewall must permit the flow.

**A NAT-PMP lease has not expired, but the router just rebooted. Why might the mapping be gone?** The gateway may have lost its mapping table during the restart. The client checks the response epoch for a state reset, then resends requests for the leases it still needs.

**A second fragment reaches the firewall before the first. Does the firewall know the destination port?** No. A later fragment has no TCP/UDP header. The device must associate it with matching state/reassembly or handle it under its fragment policy; the port cannot be inferred from that fragment alone.

## Read next

Read [NAT Traversal: STUN Checks, ICE Selection, and TURN Relaying](/en/notes/network/nat-traversal-stun-turn-ice/) to follow a session from candidates through relaying; read [NAT64 and DNS64](/en/notes/network/nat64-dns64-translation/) to understand IPv4/IPv6 translation; read [Linux firewalls: nftables, chains, and connection state](/en/notes/network/linux-firewall-nftables/) to follow a packet through hooks and rules; [Conntrack, NAT state, and firewall timeouts](/en/notes/network/conntrack-nat-state-timeouts/) for state tables and troubleshooting; and [Ephemeral ports, socket tuples, and connection limits](/en/notes/network/socket-nat-ephemeral-ports/) to reason about connection churn.

## Standards and references

- [RFC 3022 — Traditional NAT](https://www.rfc-editor.org/rfc/rfc3022.html)
- [RFC 4787 — NAT behavior for UDP](https://www.rfc-editor.org/rfc/rfc4787.html), [RFC 5382 — NAT behavior for TCP](https://www.rfc-editor.org/rfc/rfc5382.html), [RFC 5508 — NAT behavior for ICMP](https://www.rfc-editor.org/rfc/rfc5508.html), [RFC 7857 — updates to these requirements](https://www.rfc-editor.org/rfc/rfc7857.html)
- [RFC 1918 — private IPv4 addresses](https://www.rfc-editor.org/rfc/rfc1918.html)
- [RFC 6888 — CGN requirements](https://www.rfc-editor.org/rfc/rfc6888.html), [RFC 6598 — shared address space](https://www.rfc-editor.org/rfc/rfc6598.html)
- [RFC 7422 — deterministic port ranges to reduce CGN logging](https://www.rfc-editor.org/rfc/rfc7422.html), [RFC 6302 — logging source ports at Internet servers](https://www.rfc-editor.org/rfc/rfc6302.html)
- [RFC 8445 — ICE](https://www.rfc-editor.org/rfc/rfc8445.html), [RFC 8489 — STUN](https://www.rfc-editor.org/rfc/rfc8489.html), [RFC 8656 — TURN](https://www.rfc-editor.org/rfc/rfc8656.html)
- [RFC 6887 — PCP](https://www.rfc-editor.org/rfc/rfc6887.html), [RFC 8835 — WebRTC transports](https://www.rfc-editor.org/rfc/rfc8835.html)
- [RFC 6886 — NAT-PMP](https://www.rfc-editor.org/rfc/rfc6886.html), [UPnP InternetGatewayDevice:2](https://upnp.org/specs/gw/UPnP-gw-InternetGatewayDevice-v2-Device.pdf), [WANIPConnection:2](https://upnp.org/specs/gw/UPnP-gw-WANIPConnection-v2-Service.pdf)
- [RFC 8900 — IP fragmentation considered operationally fragile](https://www.rfc-editor.org/rfc/rfc8900.html)
- [RFC 4605 — IGMP/MLD proxy-based multicast forwarding](https://www.rfc-editor.org/rfc/rfc4605.html)
- [RFC 6146 — NAT64](https://www.rfc-editor.org/rfc/rfc6146.html), [RFC 6147 — DNS64](https://www.rfc-editor.org/rfc/rfc6147.html), [RFC 6877 — 464XLAT](https://www.rfc-editor.org/rfc/rfc6877.html)
- [RFC 7915 — IP/ICMP translation algorithm](https://www.rfc-editor.org/rfc/rfc7915.html), [RFC 9313 — IPv4-as-a-Service comparison](https://www.rfc-editor.org/rfc/rfc9313.html)
- [RFC 6092 — IPv6 gateway protection](https://www.rfc-editor.org/rfc/rfc6092.html), [RFC 9099 — IPv6 operational security](https://www.rfc-editor.org/rfc/rfc9099.html)
