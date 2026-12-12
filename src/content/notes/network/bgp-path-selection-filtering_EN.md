---
title: "BGP Path Selection, Policy, and Route Filtering"
category: "Network"
tags: ["network", "routing", "bgp"]
description: "Follow a prefix as it is received, filtered, selected, and advertised; understand BGP attributes, RPKI origin validation, and their limits."
sources:
  - title: "A Border Gateway Protocol 4 (BGP-4)"
    url: "https://www.rfc-editor.org/rfc/rfc4271.html"
  - title: "Default External BGP Route Propagation Behavior without Policies"
    url: "https://www.rfc-editor.org/rfc/rfc8212.html"
  - title: "BGP Operations and Security"
    url: "https://www.rfc-editor.org/rfc/rfc7454.html"
  - title: "BGP Prefix Origin Validation"
    url: "https://www.rfc-editor.org/rfc/rfc6811.html"
  - title: "Clarifications to BGP Origin Validation Based on RPKI"
    url: "https://www.rfc-editor.org/rfc/rfc8481.html"
  - title: "RPKI Origin Validation for BGP Export"
    url: "https://www.rfc-editor.org/rfc/rfc8893.html"
  - title: "Problem Definition and Classification of BGP Route Leaks"
    url: "https://www.rfc-editor.org/rfc/rfc7908.html"
  - title: "Route Leak Prevention and Detection Using Roles in UPDATE and OPEN Messages"
    url: "https://www.rfc-editor.org/rfc/rfc9234.html"
  - title: "Advertisement of Multiple Paths in BGP"
    url: "https://www.rfc-editor.org/rfc/rfc7911.html"
  - title: "A Profile for Route Origin Authorizations (ROAs)"
    url: "https://www.rfc-editor.org/rfc/rfc9582.html"
updated: 2026-10-29
translationKey: "network/bgp-path-selection-filtering"
---

A router may receive the same prefix from several networks. It must decide which path to use and then which routes to send to each neighbor. Both decisions follow the policy of the network operating the router; the number of ASes in a path is only one piece of information.

We will follow the example prefix `203.0.113.0/24` from the time a BGP UPDATE reaches a router until the route is advertised or installed for forwarding. This is a documentation prefix, not a real service address.

## What steps does a route go through?

BGP is a control-plane protocol: it exchanges routes and attributes. When forwarding a packet, the router looks up its destination in the forwarding table; among matching prefixes, longest-prefix match chooses the most specific one. Keep two questions separate:

- **For the same prefix**, which path does BGP choose from the paths it received?
- **For a destination address**, which prefix does forwarding choose from the installed prefixes?

A router may keep the routes received from peers, the selected route, the route sent to each peer, and the route loaded into the forwarding plane in separate logical tables. RFC 4271 calls these Adj-RIB-In, Loc-RIB, and Adj-RIB-Out. This is a model for understanding information flow; a product may store its actual tables differently.

In the basic example, we follow one best path for each prefix. RFC 7911 defines Add-Path so two peers can exchange multiple paths for the same NLRI; this is an extension and does not change which route is selected or which policy permits its advertisement.

| Step | What is the router deciding? | What can stop the route here? |
| --- | --- | --- |
| 1. Receive UPDATE | The peer sends an NLRI/prefix and path attributes such as AS_PATH, NEXT_HOP, and MED. | The session can be Established even though the peer has not sent this prefix. |
| 2. Import policy | Should the route from this neighbor be accepted, filtered, modified, or tagged with policy information? | The prefix is not authorized, AS_PATH does not meet policy, or a rule rejects it. |
| 3. Check usability | Can NEXT_HOP be resolved to a path, and is the route eligible for selection? | NEXT_HOP is unreachable or policy has made the route ineligible. |
| 4. Select a route | Compare the remaining eligible routes for the same prefix and put the selected route in the Loc-RIB. | Another route has higher policy preference or wins a later comparison. |
| 5. Export policy | May this route be advertised to a particular peer, and should any attributes change? | The peer is not allowed to receive the route or export policy blocks it. |
| 6. Install for forwarding | Does the routing manager install the selected route in the table used by the data plane? | A route from another protocol wins, NEXT_HOP is unusable, or the platform fails to install it. |

A session in **Established** state only means the two BGP speakers established a session. It does not prove that a prefix was sent, accepted, selected, advertised, or installed in the forwarding table.

### Import and export policy must be explicit

RFC 8212 defines a default-reject behavior for eBGP sessions without policy: a route in Adj-RIB-In is ineligible for the decision process until an explicit import policy has been applied; a route also must not be added to Adj-RIB-Out for an eBGP peer without an explicit export policy. The RFC allows implementations to provide a configuration option that differs, so operators must check the device's actual policy.

This creates a guardrail: a router does not accidentally accept every route from a neighbor or send every route it has to another neighbor. Explicit policy can still be wrong; default rejection does not replace checking prefixes and the relationship with each peer. A maximum-prefix limit can act as a circuit breaker if the route count from one peer grows unexpectedly, but it does not determine whether each prefix is authorized or has a correct origin.

## Which attributes affect route selection?

A router compares routes in stages; it does not add every attribute into one “path score.” The exact sequence can vary by implementation and configuration. RFC 4271 defines the main criteria after a route is eligible.

| Attribute or condition | How it helps the router decide | Limit to remember |
| --- | --- | --- |
| Reachable NEXT_HOP | A route can be used only if the router can find a path to its next-hop address. | A nearby next hop does not mean the entire route to the destination is faster. |
| LOCAL_PREF | Tells routers in one AS which route that network prefers; a higher value is usually preferred. | It is internal policy, not a measurement of link quality; it is not sent to eBGP peers except in the RFC's confederation case. |
| Route originated locally | When earlier criteria tie, the speaker may prefer a route it originated, as described by the RFC decision process. | This does not prove that the route is correct or may be advertised to every peer. |
| AS_PATH | When earlier preferences tie, the path with fewer ASes is commonly preferred. AS_PATH also helps detect a route returning to an AS it has already traversed. | AS count does not measure distance, latency, bandwidth, or congestion; AS_PATH is not cryptographic proof of the complete path. |
| ORIGIN | If routes still tie, RFC 4271 ranks `IGP` before `EGP`, then `INCOMPLETE`. | `IGP` is a value of the BGP attribute; it does not mean that this route was just learned from OSPF or another IGP. ORIGIN is not an RPKI state. |
| MED | Suggests which entry point a neighboring AS should use into this AS; a lower value is preferred when comparison applies. | Under RFC 4271, compare MED only between routes learned from the same neighboring AS. A missing MED is treated as the lowest value. A product may allow comparisons across different ASes. |
| eBGP or iBGP, then cost to NEXT_HOP | If earlier criteria still tie, RFC 4271 prefers a route learned through eBGP over iBGP, then uses IGP cost to NEXT_HOP. | Final tie-breaks and options such as comparing MED more broadly can differ by product. |

A community is a label that lets policy identify or classify a route. A community value does not have the same meaning at every network; the parties must agree on its meaning and the action attached to it.

## Follow one route decision

Suppose a router in an AS receives two routes for the same prefix, `203.0.113.0/24`. Both pass import policy, both NEXT_HOPs are reachable, and no other check rejects either route.

| Candidate | Neighboring peer | AS_PATH | AS count | LOCAL_PREF |
| --- | --- | --- | ---: | ---: |
| A | AS64501 | `64501 64497` | 2 | 100 |
| B | AS64502 | `64502 64496 64497` | 3 | 200 |

Path A has a shorter AS_PATH. In common route-selection procedures, the router still selects B because policy assigned it a higher LOCAL_PREF, which is considered before AS_PATH length. RFC 4271 describes the first preference as the result of local policy; how a product maps policy and applies later tie-breaks must be checked for that implementation. This is the network operator's choice: it may reflect a contract, cost, capacity, or another internal policy.

Do not directly compare the MEDs of A and B in this example: they came from different neighboring ASes. If the router instead receives two routes from AS64501, earlier criteria tie, and their MEDs are 20 and 50, the lower MED can make A win. MED suggests an entry point to the AS receiving the route; it is not an end-to-end latency measurement.

If only A's LOCAL_PREF changes from 100 to 250 while the other conditions stay the same, A wins before the router needs to compare AS_PATH lengths. That does not mean path A became shorter; the policy preference changed.

## Advertising a route is a separate decision

Selecting B as the best route for this router **does not** mean that it will send B to every neighbor. Export policy is applied separately for each peer. A route leak is propagation outside the intended policy or agreement; for example, an AS may forward a route learned from one upstream to another even though it is not acting as transit for that path. RFC 7908 classifies route leaks; the exact export rules also depend on the relationship and contract, so configure an allowlist for each peer rather than inferring permission from a route's presence in the Loc-RIB.

With iBGP, a route learned from one iBGP peer is generally not advertised to another iBGP peer. This rule avoids loops but makes a full mesh difficult to scale; route reflectors or confederations provide other structures with their own rules. LOCAL_PREF is distributed within an AS through iBGP so routers can apply the same internal policy; it is not sent to eBGP.

When advertising a route to eBGP, a router adds its AS to AS_PATH. If a router finds its own AS already in AS_PATH, it normally rejects the route to avoid using a path that loops through its AS. This detects some AS-level loops, but it does not cryptographically authenticate every AS in the path.

## What does RPKI actually validate?

Route Origin Validation (ROV) compares the advertised prefix and the AS treated as its origin with authenticated ROA data. For example, a ROA authorizes AS64497 to originate `203.0.113.0/24`, with `maxLength=24`:

| Received route | State | Why? |
| --- | --- | --- |
| `203.0.113.0/24`, origin AS64497 | Valid | The prefix and origin match the authorization. |
| `203.0.113.0/24`, origin AS64501 | Invalid | A ROA covers the prefix but does not authorize this origin. |
| `203.0.113.0/25`, origin AS64497 | Invalid | The ROA does not authorize a prefix more specific than /24 because `maxLength=24`. |
| No valid ROA covers the prefix | NotFound | There is no ROA information with which to evaluate the route. |

ROV checks the authority to **originate a prefix**. It does not validate the entire AS_PATH, the neighbor that sent the route, the quality of the path, or authorization to use the destination service. A Valid route can still be advertised to the wrong peer and cause a route leak. NotFound means that no covering data is available; it does not mean Invalid.

The validator assigns Valid, Invalid, or NotFound. The operator decides what policy to apply to each state, such as rejecting Invalid routes or only logging them. The RFC requires implementations to support policy based on validation state, but does not allow them to discard a route solely as a side effect of calculating that state when the operator has not configured such an action. A ROA describes prefix-origination authority; it is not a complete list of every valid path to the prefix.

## Troubleshoot a route that does not work

Follow the same stages a route passes through the router:

1. Is the session with the intended peer Established?
2. Did the peer send the expected prefix and path attributes?
3. What did import policy, prefix filters, and ROV do with it?
4. Can NEXT_HOP be resolved?
5. Is the route eligible, and which path won for this exact prefix?
6. Does export policy allow sending it to the destination peer, and what is actually in Adj-RIB-Out?
7. Did the routing manager choose the BGP route for installation in the FIB?
8. If it is installed, does the packet match this prefix through longest-prefix match?

“Did BGP receive the route?” is a different question from “Is the router forwarding packets through it?” Each belongs to a different stage and requires different evidence.

## Check your understanding

**Two routes have AS_PATH lengths of 2 and 3. The longer route has LOCAL_PREF 200; the shorter route has LOCAL_PREF 100. Both pass filtering and have usable NEXT_HOPs. Which route is selected?** The longer route: LOCAL_PREF 200 wins before AS_PATH length is used to distinguish them. If the shorter route's LOCAL_PREF changes to 250, it wins; that reflects a policy change, not a physical-distance measurement.

**A prefix gets RPKI state NotFound. Can you conclude that its origin is wrong and reject it?** No. NotFound means there is no covering valid ROA to evaluate it against. The operator must set an appropriate policy; this state alone proves neither that the route is valid nor invalid.

**A peer is Established, but the prefix is missing from the forwarding table. Name two places to check first.** Check whether the peer sent the prefix and whether import policy accepted it; then check NEXT_HOP reachability and whether the route won selection for that prefix. If it was selected, continue with export and FIB installation rather than blaming the session.

## Further reading

- [Internet routing and the role of BGP](/en/notes/network/internet-routing-as-bgp/): how ASes exchange reachability.
- [Diagnosing Linux interfaces, routes, and neighbors](/en/notes/network/network-diagnostics-interfaces-routes/): inspect host routes and forwarding state.
- [Routing, next hops, and gateways](/en/notes/network/routing-next-hop-and-gateway/): connect route decisions to packet paths.

### References

- [RFC 4271 §§3.2, 5.1, and 9.1–9.2](https://www.rfc-editor.org/rfc/rfc4271.html): logical RIBs, path attributes, route selection, and advertisement.
- [RFC 8212](https://www.rfc-editor.org/rfc/rfc8212.html): default eBGP import/export rejection without explicit policy.
- [RFC 7454](https://www.rfc-editor.org/rfc/rfc7454.html): operational guidance on prefix filtering, route limits, and BGP protection.
- [RFC 7908](https://www.rfc-editor.org/rfc/rfc7908.html) and [RFC 9234](https://www.rfc-editor.org/rfc/rfc9234.html): route-leak classification and the roles/OTC mechanism for detecting or preventing some propagation across unintended relationships.
- [RFC 7911](https://www.rfc-editor.org/rfc/rfc7911.html): Add-Path allows multiple paths for the same NLRI to be advertised.
- [RFC 6811](https://www.rfc-editor.org/rfc/rfc6811.html), [RFC 8481](https://www.rfc-editor.org/rfc/rfc8481.html), and [RFC 8893](https://www.rfc-editor.org/rfc/rfc8893.html): ROV state, policy control, and origin validation on export.
- [RFC 9582](https://www.rfc-editor.org/rfc/rfc9582.html): current ROA format.
