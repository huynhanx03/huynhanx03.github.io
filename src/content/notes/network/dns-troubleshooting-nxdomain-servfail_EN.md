---
title: "DNS Troubleshooting: NXDOMAIN, SERVFAIL, and Caches"
category: "Network"
tags: ["network", "dns", "troubleshooting", "resolver"]
description: "Separate application, resolver, delegation, cache, and transport failures using controlled queries."
sources:
  - title: "Domain Names - Implementation and Specification (RFC 1035)"
    url: "https://www.rfc-editor.org/rfc/rfc1035.html"
  - title: "Negative Caching of DNS Queries (RFC 2308)"
    url: "https://www.rfc-editor.org/rfc/rfc2308.html"
  - title: "Negative Caching of DNS Resolution Failures (RFC 9520)"
    url: "https://www.rfc-editor.org/rfc/rfc9520.html"
  - title: "Extended DNS Errors (RFC 8914)"
    url: "https://www.rfc-editor.org/rfc/rfc8914.html"
  - title: "DNS Transport over TCP - Implementation Requirements (RFC 7766)"
    url: "https://www.rfc-editor.org/rfc/rfc7766.html"
  - title: "Measures for Making DNS More Resilient against Forged Answers (RFC 5452)"
    url: "https://www.rfc-editor.org/rfc/rfc5452.html"
  - title: "Serving Stale Data to Improve DNS Resiliency (RFC 8767)"
    url: "https://www.rfc-editor.org/rfc/rfc8767.html"
  - title: "BIND 9 dig manual"
    url: "https://bind9.readthedocs.io/en/latest/manpages.html"
updated: 2026-10-28
translationKey: "network/dns-troubleshooting-nxdomain-servfail"
---

“DNS is broken” is not yet a diagnosis. Record which name the application asked for, which record type, which resolver it used, which RCODE came back, and where the failure occurred. The same name can produce different results on a company network, VPN, public resolver, and browser's encrypted DNS.

## Distinguish results before changing configuration

| Result | Approximate meaning | First place to check |
| --- | --- | --- |
| NOERROR with an Answer | The resolver returned data. | Confirm the RR type, TTL, address, and which result the application used. |
| NOERROR with an empty Answer | The name may exist but lack the requested RRset: NODATA. | Ask for A and AAAA separately; inspect the SOA in Authority. |
| NXDOMAIN | The complete queried name does not exist according to the response. | Check spelling, search suffix, delegation, and negative cache. |
| SERVFAIL | The resolver could not complete the query. | Check authoritative servers, DNSSEC, delegation, transport, and EDE if present. |
| REFUSED | The server deliberately refused under a policy or access rule. | Check whether this is the resolver for the current network, plus ACL and split-DNS policy. |
| Timeout/no response | No useful response arrived before the deadline. | Check routing, firewall, port 53, UDP/TCP, server reachability, and packet loss. |

NXDOMAIN differs from NODATA. A host may have AAAA but no A; asking for A and receiving NOERROR with an empty Answer does not prove the name does not exist. Conversely, NXDOMAIN is commonly cached with SOA data, so a newly created record may not appear immediately.

Modern resolvers also cache some resolution failures such as SERVFAIL or unreachable servers to avoid repeatedly asking upstream. RFC 9520 requires caching resolution failures for at least 1 second and no more than 5 minutes; the actual duration depends on the resolver. Fixing the cause therefore does not guarantee that the next query succeeds immediately.

## Ask for the right name, type, and resolver

On Linux, **getent ahosts api.example.net** goes through the operating system's name-service switch, which is closer to the path commonly used by applications. **dig @192.0.2.53 api.example.net. A** directly asks resolver 192.0.2.53 for the absolute name marked with a trailing dot. The final dot avoids a tool or configuration appending a search domain.

Then query **AAAA**, **CNAME**, or another relevant type separately. A query for A alone does not reveal whether an application tried AAAA first. Compare:

- The operating-system API with the result from dig.
- The resolver configured for the current network with the resolver in the VPN.
- An absolute name ending in a dot with a short name that uses a search list.
- A, AAAA, and the CNAME chain, if one exists.

If dig succeeds but the application still fails, the cause may be **/etc/hosts**, NSS order, the operating-system cache, a browser-specific cache, a proxy, or the application's encrypted DNS. On other operating systems, use the corresponding tools; getent is a Linux example, not a cross-platform command.

## Follow delegation when a resolver cannot find a name

**dig +trace api.example.net. A** sends iterative queries from the root down through child zones. Use the results to check the root referral, TLD NS records, domain delegation, and authoritative answer. If one step points to an unreachable nameserver or a server that is not authoritative for the delegated zone, fix the delegation or that server.

+trace usually queries root and authoritative nameservers directly; it does not use the same cache, DNSSEC policy, or split-horizon view as the recursive resolver used by the application. Therefore, a successful +trace does not prove that an internal resolver will return the same answer.

Query each authoritative server for the needed type and inspect AA, Answer, Authority, NS, and glue. Check CNAME targets, nameserver addresses, SOA serials, and TTLs. If a child zone was just created, the parent must contain the correct delegation; adding an A record in the child zone is not enough for the Internet to know which server to ask.

## Separate DNSSEC from ordinary data errors

Use **dig +dnssec @resolver api.example.net. A** to request DNSSEC-related records in the response. This does not prove that the client validated the signatures itself; an AD flag, if present, is an assertion from the resolver that the client must trust.

If a normal query returns SERVFAIL but a diagnostic query with CD (Checking Disabled) returns data, that is a clue that DNSSEC validation may be involved. Causes can include an expired signature, mismatched DS/DNSKEY, or an incorrect chain. Data returned when checking is disabled should not be used as a trusted answer; inspect the chain and Extended DNS Error (EDE) if the resolver provides one.

EDE can provide more detail, such as DNSSEC Bogus, stale answer, or policy information, but it is diagnostic data only. If it is not protected by a trusted transport or DNSSEC, it could be forged; do not let it change protocol processing.

## Compare UDP and TCP when there is a timeout

Traditional DNS uses both UDP and TCP. **dig +tcp @resolver api.example.net. A** forces the query over TCP port 53. If TCP succeeds but UDP fails, check the firewall, NAT, MTU, fragmentation, or middleboxes on the UDP path. For large responses, a server may set TC=1 so the client retries over TCP; blocking TCP/53 can break large answers while small queries still work.

A timeout does not simply mean “the DNS server is down.” The query may arrive while its response is blocked; an authoritative server may be unreachable; the transport may fail; the resolver may be backing off or caching a failure; or the application may be using another resolver. Asking several public resolvers to compare results can change privacy and policy; do so only in an environment you are authorized to inspect.

## Read Extended DNS Error as a clue

RCODE SERVFAIL groups many causes under one code. When EDNS EDE is available, a resolver can add codes such as **DNSSEC Bogus**, **Stale Answer**, or other diagnostic information. EDE does not replace the RCODE, and not every resolver or client sends or displays it.

Some resolvers may serve stale data when authoritative servers are failing to improve availability. The answer may then be usable but old; check TTL, EDE, and resolver policy rather than assuming the data was just read from an authoritative server.

## A short process to narrow the cause

1. Record the full QNAME, QTYPE, resolver, time, network/VPN, and RCODE.
2. Query through the operating-system API, then query the resolver directly using an absolute name with a trailing dot.
3. Try each relevant RR type; distinguish NXDOMAIN from NODATA.
4. If there is a failure, run +trace to check delegation and query each authoritative server.
5. If DNSSEC is suspected, compare the normal response with a DNSSEC/CD diagnostic query and inspect EDE if available.
6. If transport is suspected, compare UDP with TCP; do not conclude from one attempt.
7. After fixing the zone, check positive-cache, negative-cache, and failure-cache TTLs; an application may have its own cache.

## Check your understanding

**You create an AAAA record for a name, but an application still reports NXDOMAIN. Why?**

The application may be asking for a different name due to a search list, using another resolver, or seeing a cached NXDOMAIN. Record the actual QNAME and resolver; query the absolute name with a trailing dot and compare A/AAAA separately.

**dig +trace finds an A record, but the company resolver returns SERVFAIL. Which steps may differ?**

The company resolver may apply its own policy, cache a failure, fail to reach an authoritative server, or reject the DNSSEC chain. +trace does not use the same cache or policy; compare each delegation and inspect EDE if available.

**A TCP query succeeds while a UDP query times out. What does that suggest?**

The DNS service may be running while UDP on the path is filtered or lost because of NAT, MTU, fragmentation, or a middlebox. Inspect the UDP path; do not conclude that the entire DNS server is down.

## Read next

- [DNS: Names, Administrative Zones, and Caching](../dns-resolution-and-caching/)
- [DNS Recursive Resolvers and Delegation](../dns-recursive-resolution-delegation/)
- [Local Name Resolution and Service Discovery](../local-name-resolution-and-service-discovery/)
