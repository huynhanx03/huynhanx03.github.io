---
title: "Conntrack, NAT State, and Firewall Timeouts"
category: "Network"
tags: ["network", "firewall", "nat", "conntrack"]
description: "Read conntrack's two-way tuples, distinguish packet state from TCP states, and diagnose timeouts or table exhaustion."
updated: 2026-10-28
translationKey: "network/conntrack-nat-state-timeouts"
---

A stateful firewall must remember flows that have passed through it. Linux uses connection tracking, usually called **conntrack**, to preserve the relationship between packets in each direction. NAT uses the same information to translate replies back to the right endpoint. Understanding conntrack helps explain failures such as “the rule allows it, but the connection still times out” or “new traffic starts dropping after many connections are opened.”

## What does conntrack remember?

A flow is identified by a tuple containing the protocol, source and destination addresses, and source and destination ports when the protocol has ports. Conntrack stores one tuple for the original direction and a corresponding reply tuple. When NAT changes a tuple, the table also keeps the relationship between its pre-translation and post-translation forms.

For example, a host at `10.20.0.25:53120` connects to `198.51.100.40:443`, while the router translates the source to `203.0.113.8:41007`. Conntrack must recognize that a reply to `203.0.113.8:41007` belongs to the original flow and send it back to `10.20.0.25:53120`. If the reply takes another router or the mapping disappears before it arrives, the return path can fail.

Tuples also explain why two connections from the same client to the same server can still be different flows: a different source port, destination port, address, or protocol produces a different tuple. Some environments use conntrack zones to separate domains that may have identical tuples, such as tenants reusing the same address space.

## Conntrack state is not TCP state

In nftables, `ct state` describes how a packet relates to the conntrack table:

| State | Practical meaning |
| --- | --- |
| `new` | The packet is creating an entry or the flow is not yet recognized as bidirectional. It is not limited to TCP SYN. |
| `established` | Conntrack recognizes the packet as belonging to a flow with traffic in both directions. |
| `related` | The packet belongs to a flow associated with a known one, such as some ICMP errors or a flow predicted by a helper. |
| `invalid` | The packet does not match valid conntrack state. It can result from a malformed packet, asymmetric path, or expired state. |
| `untracked` | The packet is configured to bypass connection tracking; this is an intentional choice, not a repair for state errors. |

These labels differ from TCP states such as `SYN-SENT`, `ESTABLISHED`, and `TIME-WAIT`. Conntrack is not an application and does not verify a peer's identity. A rule such as `ct state established accept` means “allow packets from a tracked flow,” not “the flow's contents are safe.”

UDP has no handshake to announce its start or finish like TCP. Conntrack still creates an entry from its tuple, notes when it sees reply traffic, and removes the entry after a timeout. ICMP queries can also be tracked using identifiers and related fields. A stateful firewall can therefore handle several protocols even though their transport semantics differ.

## NAT attaches a mapping to a flow

For outbound NAT, the first packet matches a NAT rule and selects a mapping. While the mapping exists, conntrack applies the corresponding translation to later packets and translates replies back. Changing NAT configuration usually does not rewrite mappings that already exist; an old flow may keep using old state until its entry expires or is removed.

That is why troubleshooting should compare tuples before and after NAT instead of inspecting the rule alone. A configuration may be correct for new flows but fail to explain an existing flow that still holds a mapping. Clearing the entire conntrack table indiscriminately can interrupt many active connections; filter to the intended flow when a change is necessary, then assess the impact.

## Timeouts remove state, but there is no universal value

Each protocol and some TCP states have timeouts. A UDP entry usually remains for an idle interval; if the application stays quiet longer than that, its next packet may need to create state again. TCP has states for opening, data transfer, closing, and flows that never finish as expected. ICMP and other protocols have their own entry lifetimes.

Defaults vary by kernel, firmware, configuration, and device type. Measure the running timeout on the actual system instead of copying a value from somewhere else. A longer timeout may help an application keep an idle flow, but it keeps the entry consuming resources longer. A timeout that is too short can break a valid connection or prevent one side of an application from receiving a response.

## When the table fills or entries disappear

Conntrack is a finite resource. Connection churn, scans, large numbers of UDP flows, long-lived state, or sudden load can make the entry count rise quickly. When it reaches the limit, packets that create new flows may no longer be tracked; stateful rules may drop them or NAT may be unable to translate them.

Check values and counters before raising the limit:

```sh
sysctl net.netfilter.nf_conntrack_count
sysctl net.netfilter.nf_conntrack_max
conntrack -S
```

`nf_conntrack_count` reports allocated entries, `nf_conntrack_max` is the configured limit, and `conntrack -S` shows conntrack statistics. The kernel also exposes protocol timeouts under `net.netfilter`; check the names and values on the running kernel. Raising the limit increases memory demand, so check the memory budget and hash-table size at the same time.

## A troubleshooting sequence for one flow

1. Record the full tuple: protocol, source/destination IP and port, interface, and start time.
2. Inspect `nft list ruleset -a` for the active rules, chains, hooks, counters, and handles.
3. Find the flow with `conntrack -L`; use `conntrack -E` to watch changes over time.
4. Compare the original and reply tuples with packet captures on both sides of the firewall. Confirm that packets reach the router, leave through the right interface, and return along the same path.
5. Check state/counters, timeouts, table usage, and whether multiple NAT layers exist.
6. Change a timeout, helper, route, or limit only after identifying the cause; change one factor at a time and measure again.

`nft monitor trace` can show which rules a packet traverses after tracing is enabled for that packet. Limit its scope and duration to avoid generating excessive data. On a live system, start with counters and filtered packet captures before enabling broad logging.

## Check your understanding

**Does `ct state established` mean TCP is certainly in its `ESTABLISHED` state?** No. It is a conntrack label based on tracked traffic; TCP has a separate state machine.

**Can UDP have a conntrack entry without a connection handshake?** Yes. Conntrack tracks its tuple and removes UDP state using a timeout.

**Why might a new NAT rule not change an existing connection?** Its mapping may still be in conntrack; NAT rules are commonly consulted when the mapping is created, then the flow reuses that state.

**If the table is nearly full, should you only raise `nf_conntrack_max`?** Not yet. Find what creates the flows, check available memory, and examine timeout/churn first.

## Read next

Read [Firewalls, NAT, and connection tracking](/en/notes/network/firewalls-nat-conntrack/) for mappings and filtering, and [Linux firewalls: nftables, chains, and connection state](/en/notes/network/linux-firewall-nftables/) to apply state in rules.

## Standards and references

- [Linux kernel: Netfilter conntrack sysctl](https://docs.kernel.org/networking/nf_conntrack-sysctl.html)
- [nftables manual: connection-tracking expressions](https://netfilter.org/projects/nftables/manpage.html)
