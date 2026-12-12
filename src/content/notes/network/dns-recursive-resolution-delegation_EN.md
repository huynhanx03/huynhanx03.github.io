---
title: "DNS Recursive Resolvers and Delegation"
category: "Network"
tags: ["network", "dns", "resolver", "delegation"]
description: "Follow a cache miss through root, TLD, and authoritative servers; understand referrals, glue, and query flags."
sources:
  - title: "Domain Names - Concepts and Facilities (RFC 1034)"
    url: "https://www.rfc-editor.org/rfc/rfc1034.html"
  - title: "Domain Names - Implementation and Specification (RFC 1035)"
    url: "https://www.rfc-editor.org/rfc/rfc1035.html"
  - title: "Clarifications to the DNS Specification (RFC 2181)"
    url: "https://www.rfc-editor.org/rfc/rfc2181.html"
  - title: "Measures for Making DNS More Resilient against Forged Answers (RFC 5452)"
    url: "https://www.rfc-editor.org/rfc/rfc5452.html"
  - title: "DNS Query Name Minimisation to Improve Privacy (RFC 9156)"
    url: "https://www.rfc-editor.org/rfc/rfc9156.html"
  - title: "NXDOMAIN: There Really Is Nothing Underneath (RFC 8020)"
    url: "https://www.rfc-editor.org/rfc/rfc8020.html"
updated: 2026-10-29
translationKey: "network/dns-recursive-resolution-delegation"
---

When you enter a domain name into an application, your computer usually does not send a question to a root server. It asks a configured recursive resolver. That resolver may answer from cache; if it does not know, it follows the DNS delegations and brings the result back.

To understand why one question can produce several queries, follow a cache miss from beginning to end.

## A cold lookup through three levels

Suppose a client needs the A address for **www.shop.example.net.**, and the recursive resolver does not have the needed record.

| Step | Who asks whom? | What comes back? |
| --- | --- | --- |
| 1 | The stub asks the recursive resolver for A at www.shop.example.net | The client asks the resolver to complete the work. |
| 2 | The recursive resolver asks a root server | The root does not hold this host address; it returns a referral to find nameservers for **net.** |
| 3 | The resolver asks a net. nameserver | The TLD returns a referral to authoritative nameservers for **example.net.** |
| 4 | The resolver asks an example.net. nameserver | The parent zone returns a referral to authoritative nameservers for **shop.example.net.** |
| 5 | The resolver asks a shop.example.net. nameserver | The child zone returns A, or a CNAME that leads to another name to resolve. |
| 6 | The recursive resolver returns the result to the stub | The resolver caches eligible RRs until their TTLs expire. |

### From a lookup command to the first DNS packet

Figure 11-9 connects a user's command to the resolver's role in a small network. **A.HOME** asks its configured DNS server, **GW.HOME** (`10.0.0.1`). GW.HOME provides recursive service to the client: if the answer is cached, it can return it immediately; on a cache miss, it forwards the work to the DNS server supplied by the ISP. The figure leaves out the ISP-side resolution process, so it does not mean that each client sends packets directly to a root server.

In the book's Windows example, `ipconfig /flushdns` clears the client-side resolver cache. It does not itself clear the cache on GW.HOME or on resolvers farther upstream. `nslookup` then shows which default server is being queried; **Non-authoritative answer** indicates that the response is not marked as an authoritative answer from the zone, consistent with a resolver that may be returning cached data.

Figure 11-10 enlarges the first query packet on the path from client to resolver. It is UDP/IPv4 from `10.0.0.120:56288` to `10.0.0.1:53`: source port `56288` is the client's temporary port in this trace, while destination port 53 is the DNS port. The message has transaction ID `0x0002`, the RD flag set to request recursion, one Question for `berkeley.edu`, QTYPE A, and QCLASS IN; Answer, Authority, and Additional are empty. This packet shows the client delegating the lookup to its resolver; it does not show any upstream queries the resolver may generate afterward.

The length can be derived using the accounting shown in the book:

| Part | Bytes | Reason |
| --- | ---: | --- |
| DNS Question name | 14 | `08 berkeley 03 edu 00`: two label-length octets, 11 character octets, and the root terminator |
| QTYPE + QCLASS | 4 | Each field is 16 bits |
| DNS header | 12 | Fixed DNS header |
| UDP | 8 | Fixed UDP header |
| IPv4 | 20 | Basic IPv4 header with no options |
| Ethernet header | 14 | Ethernet header counted in the figure |
| **Total** | **72** | `14 + 4 + 12 + 8 + 20 + 14` |

The DNS message is therefore 30 bytes, the UDP datagram 38 bytes, the IPv4 datagram 58 bytes, and the total becomes 72 after adding the Ethernet header. This follows the headers listed in the figure; a VLAN tag, IPv4 options, and physical-layer framing are outside this sum. If GW.HOME already has the answer cached, the client still sends a query of this form to GW.HOME, but the resolver does not need upstream queries for that lookup.

### A transaction ID matches one query/response pair

A resolver handles both ends of a lookup: it receives a query from the client and creates its own upstream query. A transaction ID matches a response to its corresponding query; it is not an ID that must remain unchanged end to end. Figures 11-11–11-13 show a historical example:

| Transaction in the trace | UDP endpoints | Transaction ID |
| --- | --- | --- |
| Client asks its local resolver | `10.0.0.120:52882 → 10.0.0.1:53` | `0x0002` |
| Local resolver asks an upstream DNS server | `70.231.136.162:60961 → 206.13.28.12:53` | `0xB0B8` |
| Upstream DNS server answers the resolver | `206.13.28.12:53 → 70.231.136.162:60961` | `0xB0B8` |
| Resolver answers the client | `10.0.0.1:53 → 10.0.0.120:52882` | `0x0002` |

The resolver matches the upstream answer to query ID `0xB0B8`, stores the returned A record in its cache using the 10-minute TTL shown in the capture, and returns the result to the client with ID `0x0002`, which the client is waiting for. The two values illustrate separate query/response contexts; another implementation could happen to use the same numeric ID. The ID does not authenticate a response by itself: the resolver also has to match the question and datagram/socket properties under its security policy. The 10-minute TTL belongs to the book's trace; it is not a current TTL for that name.

From the client's point of view, this is a **recursive** lookup: the client delegates the complete job to the recursive resolver. The queries the resolver sends to root, TLD, and authoritative servers are usually **iterative**: each server returns data it owns or points to the next place, rather than continuing the search on the resolver's behalf.

Each exchange can use IPv4 or IPv6 independently of the data type being requested. For example, a DNS query carried over IPv6 can ask for A and receive IPv4 data; DNS is application data, while IP below it is only the transport path. Figure 11-14 makes this concrete with an SOA query carried over IPv6: the Answer contains SOA, while Authority/Additional list nameservers and their A and AAAA addresses. Carrying the packet over IPv6 does not change QTYPE to AAAA; QTYPE tells the server which RR type the client is asking for.

## Referrals connect zones

A referral is not the final answer for the host's A record. It usually contains NS records for a child zone and, when needed, glue in the additional section. The resolver caches the referral and uses it to choose the next nameserver.

Glue matters when a nameserver is located inside the zone being delegated. If **shop.example.net.** says its nameserver is **ns1.shop.example.net.**, the resolver needs ns1's address before it can ask ns1. The parent can include glue to break this loop. For a nameserver outside the child zone, the resolver may need to look up its address separately.

Glue helps locate a server; it should not be mistaken for an authoritative answer about the address of the nameserver's own host. When possible, the resolver checks authoritative data at the zone responsible for that name.

## Flags show what each side is doing

| Flag | Where it usually appears | How to read it |
| --- | --- | --- |
| RD | Client query | The client requests recursion. |
| RA | Response | The server indicates whether it offers recursion. |
| AA | Authoritative response | The server marks an answer as authoritative in that context. A referral is not the final answer for the requested RR. |
| TC | Truncated response | The answer did not fit the current transport; the client may need to retry over TCP. |
| AD | Response from a validating resolver | The resolver asserts that the data passed DNSSEC validation under its policy. The client must know whether it trusts that resolver. |

RD does not force a server to recurse. An authoritative nameserver may not accept responsibility for querying on behalf of the client. A recursive resolver can also refuse recursion under an ACL or network policy. Root and TLD servers generally do not perform recursive resolution for Internet clients.

## Cache changes the number of queries

After the first lookup, a recursive resolver may have cached more than the host's A record: the .net referral, the example.net delegation, nameserver addresses, a CNAME, and a negative answer may each be cached under their own TTL rules. A later lookup may need zero, one, or several upstream queries depending on which entries remain in cache.

An answer in the Answer section does not necessarily come from an authoritative server. A recursive resolver may return cached data; the AA flag and answer context help distinguish the cases. TTLs in cached responses usually count down. Do not infer that the server responding directly owns every RR it returns.

If a name does not exist, NXDOMAIN may be cached with SOA information. Under certain conditions, a resolver may use NXDOMAIN for descendants as described by RFC 8020. If the name exists but lacks the requested RR type, the result is NODATA; do not cache or diagnose it as NXDOMAIN.

## QNAME minimization sends less data up the tree

Traditionally, a recursive resolver could ask a root server using the full name it needs, such as **www.shop.example.net.**. With QNAME minimization, the resolver asks the root a shorter question sufficient to get a referral, then adds labels when querying the TLD and parent zone. The root only needs to know how to find **net.**; it does not need to know the specific host the client is looking for.

This reduces the name information visible to servers higher in the tree, but it does not hide the complete name from the recursive resolver chosen by the client. When the resolver does not yet know the delegation point or encounters unusual responses, the algorithm may need extra queries and has limits to prevent deeply nested names from causing excessive queries.

## DNSSEC authenticates the delegation chain

In a signed zone, DNSSEC lets a validating resolver check RRset signatures and the chain of trust across delegations. At a conceptual level, a DS in the parent links to the child's DNSKEY; an RRSIG proves that an RRset matches a key; a trust anchor starts the validation chain.

DNSSEC checks authenticity and integrity of DNS data. It does not encrypt the question, ensure that the destination server is running, or replace TLS. If validation fails, a resolver may return SERVFAIL instead of exposing unauthenticated data to the client. The AD flag matters only if the client trusts the resolver that set it and understands its validation configuration.

## Distinguish dig from dig +trace

A query sent directly to a recursive resolver, for example **dig @192.0.2.53 www.shop.example.net A**, checks the path the client uses to that resolver. **dig +trace www.shop.example.net A** typically follows referrals from the root itself, so it does not check the same recursive cache or the policy of the default resolver.

If the commands return different results, that is a clue about caching, split DNS, DNSSEC validation, or delegation; it is not enough to conclude that one side is “wrong.” Identify the server queried, the complete name, RR type, and flags in each response.

## Check your understanding

**Why can a root server help find www.shop.example.net. even though it does not know that host's address?**

The root only needs to return a referral to nameservers for .net. The resolver then asks the TLD, receives a referral to example.net, and asks the authoritative server for the final zone.

**If a response has RA=1 but AA=0, what does that often suggest?**

The server may offer recursion and return a cached or synthesized resolver result; it is not necessarily authoritative for that RR. Check the question, Answer and Authority sections, server name, and context.

**The resolver receives an upstream response with ID `0xB0B8`, while the waiting client query has ID `0x0002`. Which ID should it return to the client?**

Return `0x0002`, because that is the query the client is waiting for; `0xB0B8` matches the response to the query the resolver sent upstream. The resolver still needs to match the question and connection context rather than relying on the ID alone.

**dig +trace succeeds, but an application receives SERVFAIL from its company resolver. What should you inspect?**

Compare the company resolver's response with the delegation path: negative or stale cache, DNSSEC validation, split-horizon policy, referrals and glue, and reachability of authoritative servers. +trace does not check the company resolver's cache or policy.

## Read next

- [DNS: Names, Administrative Zones, and Caching](../dns-resolution-and-caching/)
- [DNS Message Format, Zone Transfers, and Dynamic Updates](../dns-message-zones-and-updates/)
- [DNS Troubleshooting: NXDOMAIN, SERVFAIL, and Caches](../dns-troubleshooting-nxdomain-servfail/)
