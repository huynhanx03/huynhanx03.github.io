---
title: "Internet Routing: ISPs, ASes, and BGP"
category: "Network"
tags: ["network", "routing", "bgp", "internet"]
description: "Trace a packet across Autonomous Systems, distinguish peering from transit, understand IXPs, and see what a route announcement does and does not prove."
sources:
  - title: "Guidelines for creation, selection, and registration of an Autonomous System"
    url: "https://www.rfc-editor.org/rfc/rfc1930.html"
  - title: "A Border Gateway Protocol 4 (BGP-4)"
    url: "https://www.rfc-editor.org/rfc/rfc4271.html"
  - title: "Internet Exchange BGP Route Server"
    url: "https://www.rfc-editor.org/rfc/rfc7947.html"
  - title: "Default External BGP Route Propagation Behavior without Policies"
    url: "https://www.rfc-editor.org/rfc/rfc8212.html"
  - title: "Problem Definition and Classification of BGP Route Leaks"
    url: "https://www.rfc-editor.org/rfc/rfc7908.html"
  - title: "Route Leak Prevention and Detection Using Roles in UPDATE and OPEN Messages"
    url: "https://www.rfc-editor.org/rfc/rfc9234.html"
  - title: "BGP Prefix Origin Validation"
    url: "https://www.rfc-editor.org/rfc/rfc6811.html"
  - title: "Clarifications to BGP Origin Validation Based on RPKI"
    url: "https://www.rfc-editor.org/rfc/rfc8481.html"
  - title: "A Profile for Route Origin Authorizations (ROAs)"
    url: "https://www.rfc-editor.org/rfc/rfc9582.html"
  - title: "Requirements for IP Version 4 Routers"
    url: "https://www.rfc-editor.org/rfc/rfc1812.html"
  - title: "IPv6 Prefix Length Recommendation for Forwarding"
    url: "https://www.rfc-editor.org/rfc/rfc7608.html"
updated: 2026-10-29
translationKey: "network/internet-routing-as-bgp"
---

A company has servers that must be reachable from many networks. It could connect to two ISPs so it can choose an outbound path and keep connectivity if one uplink fails. But an ISP cannot know which networks are reachable unless networks announce that reachability to one another.

BGP exchanges reachability between networks. To understand Internet routing, follow three things together: who operates a network, which routes are exchanged under which policies, and how routers actually forward packets through next hops.

## An Autonomous System is a routing-policy boundary

An **Autonomous System (AS)** is a group of prefixes operated by one or more organizations that presents a coherent routing policy to other ASes. An AS is identified by an ASN. It does not mean one router, one building, one ISP, or one IGP. An organization may use several IGPs and metrics internally; what matters at the interdomain boundary is the policy the AS presents to other networks.

| Scope | Main question | Common protocols |
| --- | --- | --- |
| Inside an AS | Which router can reach an internal network, and what is the cost to a next hop? | An IGP such as OSPF or IS-IS; static routes may also participate. |
| Between ASes | Which prefixes are announced, accepted, or propagated to each other network? | BGP, commonly eBGP between ASes and iBGP to distribute routes within one AS. |

IGP and BGP do not do the same job. BGP may provide a route to an external prefix and a NEXT_HOP address. The router still needs its internal routing table to resolve that NEXT_HOP into an interface and the next hop on the adjacent link. If BGP learns a prefix but cannot reach its NEXT_HOP, the route may not be usable.

## A map of the networks in the example

Suppose customer AS64510 has links to two providers. AS64497 announces a prefix containing the destination server:

```text
                    Provider AS64500
                   /                 \
Client -- AS64510                       ... -- AS64497 -- Server prefix
                   \                 /
                    Provider AS64501
```

The lines are network connections; they do not promise that packets will always use the drawn branch. AS64510 and each provider exchange routes through eBGP. Inside each AS, IGP and routing configuration move packets toward a suitable border router. The border router then chooses a route according to its own AS's policy.

BGP runs in the **control plane**: routers send UPDATE messages to announce prefixes and attributes. User packets run in the **data plane** through the routers and interfaces selected in the forwarding table. So AS_PATH is control-plane information about the advertised route; it is not a packet capture that records exactly every router a packet traversed.

## Transit, peering, and Internet Exchange Points

**Transit** is a service in which a provider supplies reachability to many other networks, often to the rest of the Internet as defined by a contract. **Peering** is an agreement for two networks to exchange traffic; an ordinary peering does not automatically let either side transit traffic to every Internet destination.

These relationships affect which routes each party allows to propagate. The simple model in RFC 9234 illustrates common rules:

| BGP relationship | What this network commonly advertises to the other side | What to remember |
| --- | --- | --- |
| Customer → Provider | Prefixes it originates and routes learned from its own customers. | A customer normally does not send a route learned from one provider to another provider unless it has agreed to provide transit. |
| Provider → Customer | It may provide many routes so the customer can reach the rest of the Internet. | A provider may instead supply a default route or a limited set of routes under the agreement. |
| Peer ↔ Peer | Commonly, each side's own prefixes and its customers' prefixes. | Peering does not automatically allow either side to transit all third-party networks. |

This is a common routing model, not a description of every contract. Two networks can have more complex agreements; their actual policy must reflect those agreements. RFC 8212 also defaults to rejecting eBGP routes when explicit import or export policy is missing, unless an implementation is configured to behave differently.

An Internet Exchange Point (IXP) provides infrastructure for networks to connect, often through shared Ethernet. Members can establish direct bilateral BGP sessions. Some IXPs also run a **route server** that brokers route exchange among many members through one eBGP session to the server.

A route server forwards route information according to policy; it does not forward user packets and is not a router between the members. Packets between two networks still travel across the IXP fabric between their border routers. Being present at the same IXP also does not automatically create a peering relationship: the parties still choose and configure how to exchange routes.

## Follow one packet out and one packet back

A client in AS64510 sends a packet to a server in AS64497's prefix. A simplified sequence is:

1. The host compares the destination with its subnet. Because the destination is on another network, it sends the packet to its default gateway.
2. The gateway or an internal router uses an IGP or static route to get the packet to a border router.
3. The border router looks up the server prefix. If both providers announce it and policy selects AS64500, the packet leaves through that provider.
4. Each following AS independently looks up its forwarding table and sends the packet to its next hop. BGP does not control every forwarding step inside every router.
5. When the server replies, AS64497 independently chooses a route to the client's prefix based on the routes and policies it received. It may send the response through AS64501 instead of AS64500.

Because each AS chooses routes and export policy independently, the forward and return paths may differ. This is **asymmetric routing**. It is not automatically a fault, but it can make diagnosis harder; if only one direction is blocked, also consider a stateful firewall or anti-spoofing control attached to one path. Traceroute shows replies from one probe at one moment; it does not promise that every packet or the reverse direction follows the same path.

## Which prefix wins for a destination address?

A forwarding table can contain multiple prefixes that match a destination address. The router uses **longest-prefix match**: among matching prefixes, it chooses the one with the most network bits.

| Route in the forwarding table | Example destination | Result |
| --- | --- | --- |
| `198.51.100.0/23` through Provider A | `198.51.100.42` | Matches, but is less specific. |
| `198.51.100.0/24` through Provider B | `198.51.100.42` | Also matches; /24 is more specific, so the packet follows this route. |

This rule runs after routes have been processed and installed in the forwarding table. BGP compares advertisements for the same NLRI/prefix; forwarding chooses among different prefix lengths for a particular destination address. So a /24 route can be used even if a /23 has different BGP attributes or goes through another provider. See [CIDR and subnetting through examples](/en/notes/network/cidr-subnetting-worked-examples/) to read prefix boundaries.

## Route leaks, hijacks, and the limits of RPKI

A route announcement does not prove that every host in a prefix is online or that traffic can reach it. A route leak happens when an AS propagates a route outside its intended policy scope; for example, a customer sends a route learned from Provider A to Provider B even though it has no agreement to provide transit for that route. A leak can divert traffic onto an unintended path or black-hole it.

A route hijack is a situation where an AS advertises a prefix as if it were the origin even though the prefix holder did not authorize it. RPKI Route Origin Validation (ROV) uses VRPs derived from validated ROAs to classify the prefix and origin:

- **Valid:** at least one VRP covers the prefix, authorizes the origin ASN, and permits the announced prefix length under its `maxLength`.
- **Invalid:** at least one VRP covers the prefix, but none authorizes this origin-ASN and prefix-length combination.
- **NotFound:** no VRP covers the prefix.

ROV only assigns a state; it does not automatically remove a route. Operators must configure policy to decide whether to accept a route, lower its preference, or reject it based on that state. `Invalid` signals an authorization-data mismatch; it does not by itself prove a hijack, since an incorrect or stale ROA can also mark a legitimate route Invalid.

ROV verifies **authority to originate a prefix**; it does not verify the whole AS_PATH, peering relationship, or whether the route was propagated within its intended scope. A route leak can still have a valid origin; NotFound does not mean a prefix was hijacked. Operators must combine origin validation with import/export policy, prefix filtering, and BGP relationship rules. RFC 9234 adds BGP Roles and the OTC attribute to help detect or prevent some route leaks when both peers support and correctly configure them.

## Check your understanding

**The forwarding table contains `198.51.100.0/23` through Provider A and `198.51.100.0/24` through Provider B. Which route does a packet to `198.51.100.42` use?** Provider B, because the address is inside both prefixes but /24 is more specific. This is a longest-prefix-match decision; BGP path selection compares routes for the same prefix and does not use AS_PATH to choose between /23 and /24.

**An IXP member uses a route server. Does its packet travel through the route server?** No. The route server distributes route information; the members' routers send packets directly across the IXP fabric according to their forwarding state.

**Does RPKI state Valid prove that a route cannot be leaked?** No. Valid only confirms that the ROA permits the origin to announce that prefix length; export policy and the relationship with the peer could still be wrong.

## Further reading

- [BGP path selection, policy, and filtering](/en/notes/network/bgp-path-selection-filtering/): follow a prefix through import, path selection, and export policy.
- [Routing, next hops, and gateways](/en/notes/network/routing-next-hop-and-gateway/): see how a router turns a route into a packet-forwarding decision.
- [CIDR and subnetting through examples](/en/notes/network/cidr-subnetting-worked-examples/): practice reading prefixes and network addresses.

### References

- [RFC 1930](https://www.rfc-editor.org/rfc/rfc1930.html): an AS presents one coherent routing policy to external networks.
- [RFC 4271](https://www.rfc-editor.org/rfc/rfc4271.html): BGP, route attributes, AS_PATH, UPDATE messages, and logical RIBs.
- [RFC 7947](https://www.rfc-editor.org/rfc/rfc7947.html): an IXP route server exchanges reachability but does not forward traffic.
- [RFC 8212](https://www.rfc-editor.org/rfc/rfc8212.html): default eBGP import/export rejection without explicit policy.
- [RFC 7908](https://www.rfc-editor.org/rfc/rfc7908.html) and [RFC 9234](https://www.rfc-editor.org/rfc/rfc9234.html): route-leak scope, BGP Roles, and OTC.
- [RFC 6811](https://www.rfc-editor.org/rfc/rfc6811.html), [RFC 8481](https://www.rfc-editor.org/rfc/rfc8481.html), and [RFC 9582](https://www.rfc-editor.org/rfc/rfc9582.html): origin-validation states, their limits, and the ROA profile.
- [RFC 1812 §5.2.4.3](https://www.rfc-editor.org/rfc/rfc1812.html#section-5.2.4.3) and [RFC 7608](https://www.rfc-editor.org/rfc/rfc7608.html): longest-prefix match during forwarding.
