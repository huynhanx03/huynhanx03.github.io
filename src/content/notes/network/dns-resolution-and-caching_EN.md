---
title: "DNS: Names, Administrative Zones, and Caching"
category: "Network"
tags: ["network", "dns", "name resolution", "cache"]
description: "Understand DNS as a distributed database: where names live in the tree, who can answer, and why old answers remain cached."
sources:
  - title: "Domain Names - Concepts and Facilities (RFC 1034)"
    url: "https://www.rfc-editor.org/rfc/rfc1034.html"
  - title: "Domain Names - Implementation and Specification (RFC 1035)"
    url: "https://www.rfc-editor.org/rfc/rfc1035.html"
  - title: "Clarifications to the DNS Specification (RFC 2181)"
    url: "https://www.rfc-editor.org/rfc/rfc2181.html"
  - title: "Negative Caching of DNS Queries (RFC 2308)"
    url: "https://www.rfc-editor.org/rfc/rfc2308.html"
  - title: "Negative Caching of DNS Resolution Failures (RFC 9520)"
    url: "https://www.rfc-editor.org/rfc/rfc9520.html"
  - title: "DNS Query Name Minimisation to Improve Privacy (RFC 9156)"
    url: "https://www.rfc-editor.org/rfc/rfc9156.html"
updated: 2026-10-28
translationKey: "network/dns-resolution-and-caching"
---

DNS is often introduced as the system that turns a domain name into an IP address. That is correct but incomplete: DNS is also a structured distributed database, a protocol for asking questions about data, and a caching system that keeps millions of applications from starting their search over each time.

Keep one idea in mind: DNS answers questions about data associated with a name. It does not open a connection to a server, and it does not guarantee that the address it just returned is still reachable.

## DNS stores data in a name tree

A domain name consists of labels separated by dots. Reading from right to left moves from a broader part of the namespace to a more specific one: in **api.shop.example.**, the root is represented by the final dot, **example** is a broader domain, **shop** is a child domain, and **api** is a more specific label.

The final dot marks a complete name from the root: an FQDN. If it is omitted, resolver software may try appending one or more search domains. For example, the short name **db** on a company network might be tried as **db.prod.example.** and then **db.example.**. This is a client-side configuration convenience, not a rule that changes records in public DNS. A wrong or overly broad search list can cause applications to ask for the wrong name.

DNS matching is case-insensitive. Each label is limited to 63 octets, and the encoded name has a 255-octet limit. Internationalized names are commonly converted by applications into ASCII A-labels using IDNA before a DNS query is sent; the Unicode string shown to a person and the string sent on the wire need not look the same.

## A domain and a zone describe different things

A **domain** is a branch in the name tree. A **zone** is the data that an organization or group of servers administers independently. One domain can span several zones: **example.** might delegate **shop.example.** to another team, which could then delegate **eu.shop.example.** again.

An **NS** record at the parent zone creates a delegation to the child zone. A resolver receives a referral and then asks a nameserver for the child zone. If the nameserver's name is inside the very zone being delegated, such as **ns1.shop.example.**, the resolver needs an accompanying address in the referral to contact it. That address is called **glue**. Glue breaks a circular dependency; it helps locate the nameserver but does not replace the authoritative answer from the zone that owns the address.

An authoritative server answers from the zone data it serves. A secondary authoritative server obtains a copy of the zone from a primary using AXFR or IXFR. Primary and secondary describe how zone data is distributed and administered; they do not mean that the primary must handle every user query.

## Resolvers, authoritative servers, and applications

When an application needs an address, several steps may be involved:

1. The application calls the operating system's name-resolution API.
2. The operating system may check a local cache, hosts file, or sources configured through NSS.
3. The stub resolver sends a question to a recursive resolver configured by the network, VPN, device, or application.
4. The recursive resolver answers from cache; if it lacks an answer, it follows DNS referrals and asks the relevant authoritative server.
5. The result returns to the application, which then tries to connect using TCP, UDP, or another protocol.

Several roles can be combined in one process or server, but their jobs remain different. A stub usually forwards the question; a recursive resolver is responsible for completing the lookup; an authoritative server returns data for its zone. A server can be both authoritative and recursive, but exposing recursion to every Internet user creates abuse and traffic-amplification risks.

## A cache keeps an answer until its TTL expires

Each RR has a TTL measured in seconds. The TTL is the maximum time data may be reused from a cache. It is not a promise that the data will remain correct or that a server will stay healthy for that whole time.

Suppose a resolver fetches **203.0.113.8** at 10:00 with a 300-second TTL. A client asking at 10:02 may receive the same address with about 180 seconds left. If the zone owner changes the address at 10:03, a cache that has not expired may still return the old address until that record's TTL reaches zero. This is consistency with delay, not a packet-delivery failure.

Before changing an address, an administrator may lower the TTL, wait for the old TTL to expire, and then change the data. If the TTL is lowered and the address is changed immediately, caches that already fetched the record can keep it for the old TTL. A low TTL also increases query traffic and authoritative-server load; it should not be the default for every record.

Caches also remember negative answers:

- **NXDOMAIN**: the queried name does not exist.
- **NOERROR/NODATA**: the name exists but has no RRset of the requested type, such as a name with A but no AAAA.
- Temporary resolution failures are also cached under RFC 9520: a resolver must retain them for at least 1 second and no more than 5 minutes. They are not NXDOMAIN and have a separate lifetime from negative answers.

For negative answers, the SOA in the authority section commonly provides a TTL limit for caching. The detailed rules for NXDOMAIN, NODATA, and other resolution failures differ; do not infer that an empty Answer means the name certainly does not exist.

## One lookup does not create immediate consistency

If a record is deleted or changed at an authoritative server, a resolver may still have a valid cached copy under its TTL. When several cache layers are involved, they may refresh at different times. After a DNS change, check the resolver the client actually uses and wait for the relevant TTL; asking a different nameserver does not prove that the application's cache has updated.

DNS also does not choose which address an application must connect to in every situation. A host may have several A or AAAA records, the application chooses an address using its own algorithm, the network may not route to that address, and TLS still needs to authenticate the server name. A correct record does not imply that the service is reachable.

## Privacy during resolution

A recursive resolver needs the complete name to find the final answer. With **QNAME minimization**, it sends each nameserver only the part of the name needed to get a referral, adding labels as it moves deeper. This reduces how much information root and TLD servers see, but it does not hide the complete name from the recursive resolver the user queried; it also has operational limits and may require extra queries.

## Check your understanding

**An application asks for A at api.example. and receives NOERROR with an empty Answer. Can we conclude that example does not exist?**

No. The name may exist but lack an A record; it could have AAAA or another record type. This is NODATA, which differs from NXDOMAIN. Check the SOA or authority section and query for the appropriate type.

**An administrator changes an address at 14:00. Why might a user still get the old address at 14:04?**

A resolver may have cached the record while its TTL was still valid. A change at the authoritative zone does not revoke cache copies that have already been issued. Check the TTL, the specific recursive resolver, and the operating system or application cache.

**An A record is correct, but a connection fails. Why is DNS not enough to explain the failure?**

DNS supplies data only. Routing, a firewall, the service port, server health, IPv4/IPv6 selection, TLS, and application configuration can still fail after name resolution.

## Read next

- [DNS Recursive Resolvers and Delegation](../dns-recursive-resolution-delegation/)
- [DNS Records, Queries, and Security Risks](../dns-records-protocol-security/)
- [DNS Troubleshooting: NXDOMAIN, SERVFAIL, and Caches](../dns-troubleshooting-nxdomain-servfail/)
