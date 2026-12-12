---
title: "DNS Records, Queries, and Security Risks"
category: "Network"
tags: ["network", "dns", "records", "dnssec", "security"]
description: "Read common RRs, follow DDDS/NAPTR from an identifier to a service, and distinguish DNSSEC from transport encryption."
sources:
  - title: "Domain Names - Implementation and Specification (RFC 1035)"
    url: "https://www.rfc-editor.org/rfc/rfc1035.html"
  - title: "Simple Mail Transfer Protocol (RFC 5321)"
    url: "https://www.rfc-editor.org/rfc/rfc5321.html"
  - title: "A \"Null MX\" No Service Resource Record for Domains That Accept No Mail (RFC 7505)"
    url: "https://www.rfc-editor.org/rfc/rfc7505.html"
  - title: "Classless IN-ADDR.ARPA Delegation (RFC 2317)"
    url: "https://www.rfc-editor.org/rfc/rfc2317.html"
  - title: "DNS Extensions to Support IP Version 6 (RFC 3596)"
    url: "https://www.rfc-editor.org/rfc/rfc3596.html"
  - title: "Locally Served DNS Zones (RFC 6303)"
    url: "https://www.rfc-editor.org/rfc/rfc6303.html"
  - title: "Dynamic Delegation Discovery System: The Comprehensive DDDS (RFC 3401)"
    url: "https://www.rfc-editor.org/rfc/rfc3401.html"
  - title: "Dynamic Delegation Discovery System: The Algorithm (RFC 3402)"
    url: "https://www.rfc-editor.org/rfc/rfc3402.html"
  - title: "Dynamic Delegation Discovery System: The DNS Database (RFC 3403)"
    url: "https://www.rfc-editor.org/rfc/rfc3403.html"
  - title: "The E.164 to URI DDDS Application (ENUM) (RFC 6116)"
    url: "https://www.rfc-editor.org/rfc/rfc6116.html"
  - title: "Session Initiation Protocol: Locating SIP Servers (RFC 3263)"
    url: "https://www.rfc-editor.org/rfc/rfc3263.html"
  - title: "IANA Registration of Enumservices (RFC 6117)"
    url: "https://www.rfc-editor.org/rfc/rfc6117.html"
  - title: "A DNS RR for Specifying the Location of Services (DNS SRV) (RFC 2782)"
    url: "https://www.rfc-editor.org/rfc/rfc2782.html"
  - title: "Use of SRV Records for Locating Email Submission/Access Services (RFC 6186)"
    url: "https://www.rfc-editor.org/rfc/rfc6186.html"
  - title: "IANA Registration of Instant Messaging and Presence DNS SRV RRs for SIP (RFC 5509)"
    url: "https://www.rfc-editor.org/rfc/rfc5509.html"
  - title: "Clarifications to the DNS Specification (RFC 2181)"
    url: "https://www.rfc-editor.org/rfc/rfc2181.html"
  - title: "The Lightweight Directory Access Protocol (LDAP): Technical Specification Road Map (RFC 4510)"
    url: "https://www.rfc-editor.org/rfc/rfc4510.html"
  - title: "Negative Caching of DNS Queries (RFC 2308)"
    url: "https://www.rfc-editor.org/rfc/rfc2308.html"
  - title: "Minimal Responses for ANY Queries (RFC 8482)"
    url: "https://www.rfc-editor.org/rfc/rfc8482.html"
  - title: "DNS Security Extensions (DNSSEC) (RFC 9364)"
    url: "https://www.rfc-editor.org/rfc/rfc9364.html"
  - title: "Measures for Making DNS More Resilient against Forged Answers (RFC 5452)"
    url: "https://www.rfc-editor.org/rfc/rfc5452.html"
  - title: "Preventing Use of Recursive Nameservers in Reflector Attacks (RFC 5358)"
    url: "https://www.rfc-editor.org/rfc/rfc5358.html"
  - title: "Network Ingress Filtering: Defeating Denial of Service Attacks Which Employ IP Source Address Spoofing (BCP 38 / RFC 2827)"
    url: "https://www.rfc-editor.org/rfc/rfc2827.html"
  - title: "Deprecating the Use of SHA-1 in DNSSEC Signature Algorithms (RFC 9905)"
    url: "https://www.rfc-editor.org/rfc/rfc9905.html"
  - title: "Specification for DNS over Transport Layer Security (TLS) (RFC 7858)"
    url: "https://www.rfc-editor.org/rfc/rfc7858.html"
  - title: "DNS Queries over HTTPS (DoH) (RFC 8484)"
    url: "https://www.rfc-editor.org/rfc/rfc8484.html"
  - title: "DNS over Dedicated QUIC Connections (RFC 9250)"
    url: "https://www.rfc-editor.org/rfc/rfc9250.html"
  - title: "Service Binding and Parameter Specification via the DNS (RFC 9460)"
    url: "https://www.rfc-editor.org/rfc/rfc9460.html"
  - title: "Sender Policy Framework (SPF) (RFC 7208)"
    url: "https://www.rfc-editor.org/rfc/rfc7208.html"
  - title: "Resolution of the SPF and Sender ID Experiments (RFC 6686)"
    url: "https://www.rfc-editor.org/rfc/rfc6686.html"
updated: 2026-10-29
translationKey: "network/dns-records-protocol-security"
---

One DNS name can be associated with many kinds of data. Asking for **A at www.example.net.** is not the same as asking for **MX at example.net.**: the names may be identical or related, but the RR type determines what the answer means.

DNS is therefore not a simple table of hostnames and IP addresses. It is a collection of RRsets, each with its own name, type, class, TTL, and data.

## The structure of a resource record

An RR contains an **owner name**, **type**, **class**, **TTL**, **RDLENGTH**, and **RDATA**. The type tells the receiver how to interpret RDATA. For example, A contains a 32-bit IPv4 address; AAAA contains a 128-bit IPv6 address; MX contains a preference value and the name of a mail exchanger.

An **RRset** is a group of records with the same owner name, class, and type but different RDATA. For example, one name can have two A records that publish two IPv4 addresses. TTLs for records in the same RRset must be consistent. A resolver commonly caches and returns the RRset according to its TTL, but an application may choose an address from that set using its own rules.

## Common RRs and the questions they answer

| Type | Practical question | Meaning |
| --- | --- | --- |
| A, AAAA | What IPv4 or IPv6 address is associated with this name? | Returns an address; it does not check whether a service is listening there. |
| NS | Which nameservers serve this zone? | Used for delegation and zone operation. |
| SOA | What are the zone's administrative and version details? | Contains MNAME, RNAME, serial, and timers; it also participates in negative caching. |
| CNAME | Which canonical name is this alias pointing to? | Directs the client to another name, which must then be resolved. |
| DNAME | Where should an entire subtree of child names be redirected? | Applies to a subtree; unlike CNAME, which applies to one owner name. |
| PTR | Which reverse name is associated with this address? | Used under in-addr.arpa for IPv4 and ip6.arpa for IPv6; it is not derived automatically from A/AAAA. |
| MX | Which hosts receive mail for this domain? | A lower preference value is favored; this is not the domain's web address. |
| TXT | What text or application data is associated with this name? | Used by several standards with their own syntax, such as SPF, DKIM, and DMARC. |
| SRV | At which host, port, and transport can a service be found? | Carries priority, weight, port, and target; clients must understand the service convention. |
| SVCB, HTTPS | Which alternative endpoint or connection parameters are available? | Publishes service bindings; HTTPS records are for supporting HTTP/HTTPS clients. |
| NAPTR | Which DDDS rule transforms an application string into the next target? | A more general mechanism for some systems such as ENUM; it is not the default for every service. |

For Internet data, the class is usually IN. NS, A, and AAAA records form the familiar parts of the name tree; SOA, MX, PTR, SRV, TXT, and other types represent different relationships.

## Reverse DNS is a separate name tree

Forward resolution starts with a name such as `host.example.net.` and looks up A or AAAA. Reverse DNS starts with an IP address and asks which name has been published for it. These directions use separate branches of DNS data: an A record does not create a PTR, and a PTR does not create A/AAAA.

For IPv4 `192.0.2.129`, reverse the four octets and append `in-addr.arpa.`. The PTR question is therefore for `129.2.0.192.in-addr.arpa.`. Reversed octet labels let the reverse tree delegate authority along address blocks. The PTR answer may point to `host129.example.net.`; if an application needs that name's address, it may need to query A/AAAA separately.

For IPv6, first expand the address to all 32 hexadecimal digits, removing `:` and expanding `::`. Then reverse the 32 nibbles, put a dot between each digit, and append `ip6.arpa.`. For example, expand `2001:db8::1` to `2001:0db8:0000:0000:0000:0000:0000:0001` before reversing it. IPv6 uses one nibble per label, while IPv4 uses one octet per label.

### Delegating an IPv4 /25 reverse block

DNS delegates authority at label boundaries; it does not automatically understand an address boundary inside an octet. Suppose an organization receives `192.0.2.128/25`. The reverse name for `192.0.2.129` is still `129.2.0.192.in-addr.arpa.`, but the parent zone `2.0.192.in-addr.arpa.` cannot use a single octet label to delegate exactly half of that range. RFC 2317 describes a compatible convention: the parent creates a CNAME alias for each delegated address and delegates a child zone whose name includes the prefix.

```dns
; In the parent zone 2.0.192.in-addr.arpa.
128/25  NS      ns1.example.net.
129     CNAME   129.128/25.2.0.192.in-addr.arpa.

; In the child zone 128/25.2.0.192.in-addr.arpa.
129     PTR     host129.example.net.
```

When a resolver asks for PTR at `129.2.0.192.in-addr.arpa.`, it receives the CNAME and continues with the target name. Delegation at `128/25` routes that lookup into the organization's zone, where the actual PTR lives. This is a naming convention for splitting authority; the DNS query algorithm does not change. The parent must keep its CNAMEs and NS delegation aligned with the allocated range, while the organization manages PTR records in the child zone. If the child has PTR data but the parent lacks the alias and delegation, outside resolvers have no route to reach it.

For private addresses or special ranges with no public reverse data, sending queries to the public DNS tree often creates useless traffic and can disclose internal names. RFC 6303 recommends that iterative and recursive resolvers serve the special reverse zones listed in the document locally, unless configured otherwise. A successful PTR lookup still proves only that the reverse zone published that name; it is not cryptographic proof of a machine's identity.

**Check yourself:** if `192.0.2.129` has a PTR pointing to `host129.example.net.` but that name has no A record pointing back to `192.0.2.129`, can you conclude the PTR is wrong? Not necessarily: forward and reverse data are managed by separate zones and may be out of sync or intentionally differ. Check the relevant operator and application policy; PTR itself does not authenticate a peer.

## How does MX choose a mail server?

MX answers a different question from A/AAAA: “Which host should a sending MTA connect to in order to deliver mail for this domain?” An MX record contains a preference and an **exchange** hostname. The sender sorts preference values in ascending order: lower numbers are tried first.

```dns
example.net.  MX  10  mx-a.example.net.
example.net.  MX  10  mx-b.example.net.
example.net.  MX  50  mx-backup.example.net.
```

The MTA resolves A/AAAA for the exchanges and tries their addresses in order. For MX records with equal preference, RFC 5321 requires the sender to randomize their order when there is no clear reason to favor one host; this helps spread attempts but is not a health check or a guarantee of even load. Larger preference values provide alternatives when more-preferred hosts cannot be used. A sender may need to queue and retry after a temporary failure; MX describes candidate order, not successful delivery.

| DNS result | How the MTA interprets it |
| --- | --- |
| MX records are present | Use the listed exchanges in preference order. Do not bypass failed MX records by using A/AAAA of the domain itself. |
| No MX records are present | Use **implicit MX**: treat the queried domain itself as an exchange with preference 0, then look up its A/AAAA. |
| An MX target cannot be resolved or no listed exchange is usable | Report a delivery error; the presence of MX records does not permit falling back to A/AAAA at the original domain. |

An exchange hostname must resolve directly to at least one A/AAAA address; do not configure an exchange as a CNAME. This is different from the original domain in a recipient address: SMTP can follow a CNAME for that original name and then look up MX again, but the name in MX RDATA must be a valid mail host.

A domain that accepts no mail can publish **Null MX**: a single RR of the form `example.net. MX 0 .`. The dot in the exchange field means “there is no mail exchanger”; under RFC 7505, no other MX may accompany it. This tells senders that the domain accepts no mail instead of letting them apply implicit MX and try the domain's web address.

**Check yourself:** `shop.example.net.` has an A record for its web server, MX 10 `mail-a.shop.example.net.`, and MX 20 `mail-b.shop.example.net.`. If mail-a temporarily refuses connections, may the sender skip MX and send to the A address of `shop.example.net.`? No. Because MX records exist, the sender uses the listed exchanges; the original domain's A record is an implicit MX only when no MX exists.

## NAPTR and DDDS: from an identifier to a service

SRV works when an application already knows the service name to query, such as `_submission._tcp.example.net.`. Sometimes the input is a different kind of string, such as an E.164 telephone number, and the application must discover a matching service or URI. **DDDS** (Dynamic Delegation Discovery System) solves this with a chain of lookup rules. When DNS is the database, the keys are domain names and NAPTR records store the rules.

A DDDS application defines its unique input string (**Application Unique String**, AUS), the first rule that creates a lookup key, the databases it may use, and the expected final output. The process then works as follows:

1. The first rule turns the AUS into an initial DNS key.
2. The client queries NAPTR at that key and considers the rules in the order defined by the application.
3. A rule transforms the **original AUS** into either a final URI or another key for the next lookup.
4. The client stops at a terminal rule. If intermediate keys lead back to a name already visited, the client must detect the loop instead of querying forever.

The DNS key tells the client **where to look up rules**. A rule found at a later step is still applied to the original AUS; the DNS key produced by the previous step does not become the new input string. In ENUM, a non-terminal NAPTR commonly has empty Flags and places the next domain name in Replacement; a NAPTR with the `U` flag terminates the process and returns a URI.

| NAPTR field | Role |
| --- | --- |
| Order | Rule-processing group; lower values are considered first. |
| Preference | Priority among rules with the same Order; it is not a load-balancing weight like SRV's weight. |
| Flags | Signals whether the rule terminates or has another step, according to the application's convention. In ENUM, `U` means the result is a URI. |
| Services | Describes which service the rule applies to; the application defines its meaning, such as `E2U+sip` for ENUM-to-SIP. |
| Regexp | A substitution applied to the original AUS to produce a result or next key. |
| Replacement | Can supply a domain name as the next key. For a non-terminal ENUM rule, it contains the next FQDN and Regexp must be empty. |

Regexp and Replacement are alternative forms of the substitution rule; they are not combined in one NAPTR record. The application also defines how its Flags and Services values are interpreted.

### Trace an E.164 number through ENUM

Suppose the application receives the illustrative number `+1-202-555-0142`. ENUM removes formatting characters to create the AUS `+12025550142`. Its first rule removes the `+`, reverses the digits, inserts dots between them, and appends `.e164.arpa.`:

```text
+12025550142  →  12025550142  →  24105552021
              →  2.4.1.0.5.5.5.2.0.2.1.e164.arpa.
```

The client queries NAPTR at that name. Suppose the answer contains this single illustrative rule:

| Order | Preference | Flags | Services | Regexp | Replacement |
| ---: | ---: | --- | --- | --- | --- |
| 100 | 10 | `U` | `E2U+sip` | `!^[+]12025550142$!sip:12025550142@example.net!` | `.` |

The expression checks the original AUS and produces `sip:12025550142@example.net`. In NAPTR, Regexp and Replacement are alternative forms; `.` means the Replacement field is unused in this rule. The `U` flag says the result is a URI, and `E2U+sip` describes an ENUM-to-SIP service. These are teaching values; they do not claim that the domain has a real NAPTR record or that the number can be called.

Receiving a URI only solves **where to look next**. A SIP client still follows the SIP server-location procedure to discover the right address, port, and transport; that procedure can use NAPTR followed by SRV under RFC 3263. If DNSSEC is validated, it protects the integrity and origin of DNS data in the signed chain; it does not prove that the peer at the other end is the intended user or service. The application still needs its own identity check, such as TLS validation when its protocol requires it.

## SRV tells a client where a service listens

MX says which hosts receive mail for a domain. **SRV** is more general: it tells a client which host offers a particular service, which protocol it uses, and which port to contact. The SRV type is `33`; clients commonly query a name shaped like **`_Service._Proto.Name`**, for example **`_submission._tcp.example.net.`**. The underscores separate service and protocol labels from ordinary hostnames. The application's specification must define the SRV name its clients query; inventing a label does not make software use it.

An SRV RR has these data fields:

| Field | Size | Meaning |
| --- | ---: | --- |
| Priority | 16 bits | Lower numbers are tried first. Targets with the same priority form a selection group. |
| Weight | 16 bits | Relative weight within the same priority only; a larger weight should be selected more often. |
| Port | 16 bits | Port on which the service listens at the target. |
| Target | Domain name | Host providing the service; the client needs its A/AAAA address to connect. |

The client applies priority before weight. It orders priority groups from low to high and moves to a later group only when the preferred targets cannot be used. Within one priority group, RFC 2782 describes a weighted random ordering: choose an integer from `0` through the sum of weights, compare it with each record's cumulative weight, and select the first record whose cumulative value is at least the chosen number. With weights `70` and `30`, the first choice is approximately `70.3%` and `29.7%` under the inclusive `0..100` draw; over many choices, the observed frequency approaches 70:30. This is random selection, not a promise that exactly 70 of every 100 connections go to one target.

For example, a mail client knows **example.net** but not which host accepts outgoing mail. The zone could publish:

```dns
_submission._tcp.example.net. 3600 IN SRV 10 70 587 submit-a.example.net.
_submission._tcp.example.net. 3600 IN SRV 10 30 587 submit-b.example.net.
_submission._tcp.example.net. 3600 IN SRV 20  0 587 submit-backup.example.net.
```

The client tries priority `10` targets first, with weight guiding the order between `submit-a` and `submit-b`; if those hosts cannot accept the connection, it can try `submit-backup` at priority `20`. Weight is static distribution data cached with the RRset. It does not measure current load, health-check a server, or move traffic according to CPU use or active connection count.

The target must be a host name, not a CNAME alias, and it needs an A/AAAA record. A server may include helpful addresses in the Additional section, but if they are missing or expired, the client must look them up itself. A target of `.` means the service is **not available at this domain**; it is not a host name to resolve.

### SRV lets a mail client discover its configuration

RFC 6186 lets a mail client start with just the user's email address, take its domain, and query defined SRV labels for mail submission and message access. Common labels include:

| Query name | Service | How TLS starts |
| --- | --- | --- |
| `_submission._tcp` | Mail submission, commonly port `587`. | May use `STARTTLS`, as specified by configuration and protocol. |
| `_imap._tcp` | IMAP message access, commonly port `143`. | The server may require `STARTTLS` before authentication. |
| `_imaps._tcp` | IMAP protected by TLS from the start, commonly port `993`. | TLS from the start. |
| `_pop3._tcp` | POP3 message access, commonly port `110`. | The server may require `STLS` before authentication. |
| `_pop3s._tcp` | POP3 protected by TLS from the start, commonly port `995`. | TLS from the start. |

Priority can also express a domain's preference for IMAP over POP3: a client supporting both can query both services and try the group with the lower priority value first. If a domain publishes no SRV records, the client needs its own fallback, such as asking the user for a host and port or applying another heuristic. SRV helps locate an endpoint; it does not prove that the endpoint is the correct server. With TLS, the client must still validate a certificate for the appropriate service identity before sending credentials.

Some SIP services use a special protocol label. Queries such as **`_im._sip.example.com.`** and **`_pres._sip.example.com.`** use `_sip` as the registered protocol label for SIP-based instant messaging and presence; here `_sip` is neither `_tcp` nor `_udp`. A client must follow its application's service-discovery convention instead of replacing every protocol label with TCP.

For HTTP, a compatible client can query an HTTPS RR. SVCB/HTTPS can publish a target, port, or protocol parameter such as ALPN; the client still needs to verify the endpoint and preserve the original HTTPS identity when validating TLS. The new record is useful only when the client and relevant infrastructure support it. It does not make every library switch to a new transport automatically.

## Three kinds of data that are often confused

**A CNAME is not an address.** If **www.example.net.** is a CNAME for **edge.cdn.example.**, the resolver must continue by fetching data for the target name. Long alias chains add steps and can loop; a name with a CNAME normally cannot also contain other ordinary data at that owner.

**A PTR is not automatically the reverse of A/AAAA.** The administrator of a reverse zone must publish PTR data separately. An A record can point to an address whose PTR is absent or points to another name. Reverse lookup is useful for investigation, logs, or some policies, but it does not prove the peer's trusted identity.

**TXT does not mean arbitrary structure that all software interprets the same way.** DNS only transports the string; an application standard defines its syntax and how to evaluate it. SPF is one example: its policy is published as TXT, but mail software decides how to check and interpret it.

## SPF checks authorization to use a domain in email

SPF lets a domain publish which sending hosts may use that domain in the **SMTP MAIL FROM** or **HELO/EHLO** identity. The receiver compares the IP address of the SMTP connection with the domain's TXT policy. This checks authorization to use a domain in the SMTP envelope; SPF does not check the user-visible `From:` header, authenticate a human sender, or prove that an email's content is safe.

An SPF version 1 policy is published in **one TXT RR** beginning with `v=spf1`. For a non-empty reverse-path, the receiver checks the domain in `MAIL FROM`; for an empty reverse-path, it normally uses the HELO/EHLO identity. A single owner name should have only one SPF record; multiple SPF records cause `PermError`. RR type 99 was proposed historically, but RFC 7208 does not use that type for SPF v1 processing.

In the book's historical example, the provider's TXT response also contains an `spf2.0/pra` line. That is a separate **Sender ID** format, not a second SPF v1 record. SPF v1 is now specified separately by RFC 7208 and queries TXT only; RFC 6686 concluded the Sender ID experiments, while noting that SPF was widely implemented and deployed. Do not copy the `spf2.0/pra` line into a modern SPF policy.

```dns
example.net. TXT "v=spf1 ip4:192.0.2.0/24 ip6:2001:db8:10::/48 include:_spf.example.org ~all"
```

This is an illustrative policy, not a claim that the record exists. `v=spf1` selects the version; `ip4` and `ip6` directly match the sender's IP address; `include` asks the receiver to evaluate another domain's policy and matches only when that evaluation returns `Pass`; `~all` matches everything that remains and produces `SoftFail`. In RFC 7208, `v=spf1` is the **version section**, while `include` and `all` are mechanisms; calling every part a “modifier” blurs distinct terms.

`include` does not copy the other domain's mechanisms into the current policy. It runs a nested check against the same IP and sender identity: `Pass` makes `include` match; `Fail`, `SoftFail`, or `Neutral` makes it not match so the current policy can continue; `TempError`, `PermError`, and a referenced domain with no SPF produce the corresponding exceptions under the RFC. By contrast, `redirect=domain` is a fallback for the **whole policy** when no mechanism matches. If the policy contains `all`, `redirect` is ignored. Thus, `include` commonly authorizes an external sending provider, while `redirect` shares one policy across domains under the same administration.

The checker evaluates mechanisms from left to right and stops at the first match. A qualifier before a mechanism determines the result:

| Qualifier | Result | Meaning |
| --- | --- | --- |
| `+` or omitted | Pass | The policy authorizes this IP to use the domain in the identity being checked. |
| `-` | Fail | The policy says this IP is not authorized. |
| `~` | SoftFail | The policy marks the IP as suspicious, but final handling belongs to the receiver. |
| `?` | Neutral | The policy makes no assertion for this matching case. |

Because `all` always matches, its position matters: after `~all`, mechanisms that follow will not run. SPF can also return `None`, `TempError`, or `PermError` when there is no policy, DNS is temporarily failing, or the policy is malformed or exceeds limits. Receivers apply local policy to these results; SPF does not require every system to reject a message on `SoftFail` or `Fail`.

DNS lookups are bounded so that a long policy cannot create an excessive chain of queries. Across one evaluation, the total number of mechanisms/modifiers that trigger DNS lookups is limited to **10**; exceeding the limit returns `PermError`. Common terms that consume the limit include `include`, `a`, `mx`, `ptr`, `exists`, and `redirect`; `ip4`, `ip6`, and `all` do not need DNS lookups. Thus, adding many nested `include` terms can make a policy fail even if each part looks reasonable by itself.

There is also a separate limit: one `mx` mechanism must not inspect more than 10 A/AAAA addresses for each MX host. The RFC recommends limiting **void lookups**—queries that return NXDOMAIN or NOERROR with no answer—to at most two; exceeding that limit yields `PermError`. The `ptr` mechanism is costly, slow, and burdens reverse-DNS infrastructure, so the RFC recommends that domains not publish it. These limits prevent one email check from turning into an uncontrolled chain of DNS work.

SPF also has a limit when mail is forwarded: the receiver sees the forwarder's IP, not the original sending server's IP, so SPF may fail even for legitimate mail. DKIM signs some message content with a cryptographic key; DMARC applies policy based on alignment with the visible domain. These mechanisms cover different parts and can complement SPF, but they do not turn an SPF result into proof that a human sender has a real identity.

**Check yourself:** if `ip4:192.0.2.0/24` matches, is the final `-all` mechanism evaluated? No. SPF stops at the first matching mechanism, so this example returns Pass; `-all` applies only when none of the preceding mechanisms matches.

## Why ANY is not a “fetch everything” command

QTYPE=ANY is a meta-query, not a promise that a server will return every RR for a name. Under RFC 8482, an authoritative server may return a minimal response for operational or abuse-prevention reasons. To learn specific data, query the appropriate type such as A, AAAA, MX, NS, or TXT. This also avoids receiving a dataset that is both incomplete and hard to interpret.

## DNSSEC authenticates data; DoT, DoH, and DoQ protect a channel

DNSSEC gives a validating resolver a way to check RRset origin and integrity, along with evidence for negative answers in signed zones. Common DNSSEC records include DNSKEY, DS, RRSIG, and NSEC/NSEC3. DS links a delegation from the parent to the child's key; RRSIG covers an RRset; a validating resolver follows this chain to a trust anchor.

DNSSEC does not encrypt the queried name or hide the client's IP address. RFC 9905 prohibits using certain SHA-1-based signature algorithms when creating DNSSEC data; operators must follow current algorithm and support status instead of copying historical configurations.

DoT, DoH, and DoQ encrypt and authenticate the transport between a client and its chosen resolver. They help limit on-path reading or modification of queries, but they do not independently prove that a DNS answer is correct zone data. DNSSEC and encrypted DNS solve different problems. When using a public encrypted resolver, the client is still choosing to trust that resolver's operator; the operator still sees the queries it must process.

## Cache poisoning and amplification

A resolver must match a response to an outstanding query, including addresses and ports, transaction ID, name, class, and type. RFC 5452 requires unpredictable query IDs and source ports to make forged responses harder to match. These are probabilistic defenses; DNSSEC adds cryptographic verification for signed zones.

### Trace a Kaminsky-style cache-poisoning attempt

Suppose the resolver cache has no `A host.example.test` record. An attacker can trigger queries for random names below `example.test`, causing the resolver to send repeated upstream queries, then race forged responses against them by guessing the transaction ID and source port. One forged response may include an `NS example.test` record pointing to an attacker-controlled nameserver and glue in the Additional section. If the resolver accepts the response and caches that delegation, later queries for many names in the zone can be sent to the fake server, not only `host.example.test`. This is one variant the book uses to explain the Kaminsky attack; success also depends on the resolver's response checks and which authority data it permits into cache.

RFC 5452 requires a resolver to match a response against the full outstanding query: endpoint addresses and ports, query ID, QNAME, QCLASS, and QTYPE; query IDs and source ports must also be hard to predict. Randomizing both raises the number of guesses an attacker must try, but remains probabilistic. For signed zones, a validating resolver also checks DNSSEC; signatures do not help for unsigned names or clients that do not use a validating resolver.

### DNS-0x20 adds a nonce through letter case

DNS names are case-insensitive. DNS-0x20 randomizes the upper/lowercase pattern of ASCII letters in the QNAME, then checks whether the response echoes the same pattern. That pattern acts as an extra nonce, making a guessed response harder to match. It is not a MAC or signature, depends on devices along the path preserving case, and does not stop an attacker who can observe the query. Treat it as an additional entropy layer discussed in the book, not a replacement for response validation or DNSSEC.

### Distinguish cache poisoning from DNS reflection

Cache poisoning makes a resolver store false data so later queries receive forged answers. Reflection/amplification targets availability: an attacker spoofs a victim's source address, sends a small query to an open recursive resolver, and causes the larger response to go to the victim. The book cites a 2001 incident using small MX queries for `AOL.COM`, with responses about 20 times larger; that is a historical measurement from that example, not a fixed amplification ratio for DNS today. Query/response sizes, EDNS, DNSSEC, and server policy all affect the ratio.

RFC 5358 recommends that recursive resolvers serve only intended clients, that authoritative-only servers disable recursion, and that operators separate the roles when practical. Authoritative servers can still be used as reflectors, but generally offer less amplification and must serve public queries; controlling recursion is therefore a key operational boundary. BCP 38 reduces source-address spoofing through ingress filtering at the sending network. An internal network should also verify which interfaces its resolver actually listens on rather than assuming the DNS service is internal-only.

## Check your understanding

**Can a name have A, AAAA, and CNAME records at once?**

Ordinarily, a CNAME cannot coexist with other ordinary data at the same owner name. A name can have multiple A or multiple AAAA records, but CNAME marks an alias that sends the resolver to the target name.

**An SRV record returns the right target and port, but the application cannot connect. What steps remain?**

The client must resolve A/AAAA for the target, have a route to the address, pass through a firewall to the port, find a listening service, and, if it uses TLS, validate a certificate for the correct service name.

**Does a successful DoH lookup prove that the response was DNSSEC-authenticated?**

No. DoH protects the client-to-resolver channel. DNSSEC validates DNS data; the client must validate it itself or trust a resolver that validates and understand the AD flag.

**Does DNS-0x20 cryptographically authenticate a response?**

No. The randomized case pattern adds a nonce a forged response must guess; it is not a signature, and an attacker who can observe the query can learn the nonce.

**If one DDDS rule produces a new DNS key, which string does the next rule use as its input?**

It still uses the original AUS, such as `+12025550142`. The new key only tells the client where to query the database; it does not become the input to the next rule's expression.

## Read next

- [DNS Message Format, Zone Transfers, and Dynamic Updates](../dns-message-zones-and-updates/)
- [Local Name Resolution and Service Discovery](../local-name-resolution-and-service-discovery/)
- [DNS Troubleshooting: NXDOMAIN, SERVFAIL, and Caches](../dns-troubleshooting-nxdomain-servfail/)
