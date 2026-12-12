---
title: "DNS Message Format, Zone Transfers, and Dynamic Updates"
category: "Network"
tags: ["network", "dns", "edns", "zone", "update"]
description: "Read DNS wire messages, follow TCP fallback, and understand how zones are updated or copied safely."
sources:
  - title: "Domain Names - Implementation and Specification (RFC 1035)"
    url: "https://www.rfc-editor.org/rfc/rfc1035.html"
  - title: "Domain Names - Concepts and Facilities (RFC 1034)"
    url: "https://www.rfc-editor.org/rfc/rfc1034.html"
  - title: "Negative Caching of DNS Queries (RFC 2308)"
    url: "https://www.rfc-editor.org/rfc/rfc2308.html"
  - title: "Clarifications to the DNS Specification (RFC 2181)"
    url: "https://www.rfc-editor.org/rfc/rfc2181.html"
  - title: "Internationalized Domain Names for Applications (IDNA): Definitions and Document Framework (RFC 5890)"
    url: "https://www.rfc-editor.org/rfc/rfc5890.html"
  - title: "Internationalized Domain Names in Applications (IDNA): Protocol (RFC 5891)"
    url: "https://www.rfc-editor.org/rfc/rfc5891.html"
  - title: "IPv4 Address Blocks Reserved for Documentation (RFC 5737)"
    url: "https://www.rfc-editor.org/rfc/rfc5737.html"
  - title: "Reserved Top Level DNS Names (RFC 2606)"
    url: "https://www.rfc-editor.org/rfc/rfc2606.html"
  - title: "DNS Extensions to Support IP Version 6 (RFC 3596)"
    url: "https://www.rfc-editor.org/rfc/rfc3596.html"
  - title: "Extension Mechanisms for DNS (EDNS(0)) (RFC 6891)"
    url: "https://www.rfc-editor.org/rfc/rfc6891.html"
  - title: "DNS Name Server Identifier (NSID) Option (RFC 5001)"
    url: "https://www.rfc-editor.org/rfc/rfc5001.html"
  - title: "Secret Key Transaction Authentication for DNS (TSIG) (RFC 8945)"
    url: "https://www.rfc-editor.org/rfc/rfc8945.html"
  - title: "Indicating Resolver Support of DNSSEC (RFC 3225)"
    url: "https://www.rfc-editor.org/rfc/rfc3225.html"
  - title: "DNS IANA Considerations (RFC 6895)"
    url: "https://www.rfc-editor.org/rfc/rfc6895.html"
  - title: "Secret Key Establishment for DNS (TKEY RR) (RFC 2930)"
    url: "https://www.rfc-editor.org/rfc/rfc2930.html"
  - title: "DNS Transport over TCP - Implementation Requirements (RFC 7766)"
    url: "https://www.rfc-editor.org/rfc/rfc7766.html"
  - title: "DNS Zone Transfer Protocol (AXFR) (RFC 5936)"
    url: "https://www.rfc-editor.org/rfc/rfc5936.html"
  - title: "Incremental Zone Transfer in DNS (RFC 1995)"
    url: "https://www.rfc-editor.org/rfc/rfc1995.html"
  - title: "A Mechanism for Prompt Notification of Zone Changes (DNS NOTIFY) (RFC 1996)"
    url: "https://www.rfc-editor.org/rfc/rfc1996.html"
  - title: "Dynamic Updates in the Domain Name System (RFC 2136)"
    url: "https://www.rfc-editor.org/rfc/rfc2136.html"
  - title: "Secure Domain Name System (DNS) Dynamic Update (RFC 3007)"
    url: "https://www.rfc-editor.org/rfc/rfc3007.html"
  - title: "DNS Serial Number Arithmetic (RFC 1982)"
    url: "https://www.rfc-editor.org/rfc/rfc1982.html"
updated: 2026-10-29
translationKey: "network/dns-message-zones-and-updates"
---

A DNS response may be only a few dozen bytes, yet it can contain several layers of information: the original question, processing status, an answer, a delegation, and extra data that helps the client continue. The same message format is also reused for zone transfers, NOTIFY, and dynamic updates.

Reading the message one field at a time helps distinguish “the server does not know,” “the server refused,” “the answer was truncated,” and “this is a referral.”

## The fixed 12-byte header

| Field | Size | Purpose |
| --- | --- | --- |
| ID | 16 bits | Matches a response to an outstanding query; it must be combined with other data for safe matching. |
| Flags | 16 bits | QR, opcode, AA, TC, RD, RA, Z, AD, CD, and RCODE. |
| QDCOUNT | 16 bits | Number of questions. An ordinary query has one question. |
| ANCOUNT | 16 bits | Number of RRs in Answer. |
| NSCOUNT | 16 bits | Number of RRs in Authority; depending on the message, this field can have another meaning. |
| ARCOUNT | 16 bits | Number of RRs in Additional; it may contain EDNS OPT. |

In an ordinary query, QR=0; a response sets QR=1. Opcode QUERY is 0, DNS NOTIFY is 4, and DNS UPDATE is 5. RCODE indicates a result such as NOERROR, FORMERR, SERVFAIL, NXDOMAIN, or REFUSED; EDNS extends the codes that can be carried.

Flags do not replace section contents. RD says the client requested recursion, RA says the server supports it, AA marks an authoritative answer, and TC says the message was truncated. AD/CD relate to DNSSEC validation and must be understood in the trust relationship between a client and its resolver.

## Questions, RRs, and sections

### A question states what the query asks for

The Question section has the number of entries given by QDCOUNT; an ordinary query usually has one. Each Question contains the name, data type, and class being requested:

| Field | Size | Meaning |
| --- | --- | --- |
| QNAME | Variable | The name to look up, encoded with the wire labels described above. |
| QTYPE | 16 bits | The requested record type, such as A=`00 01` or AAAA=`00 1c`. |
| QCLASS | 16 bits | The requested class; ordinary Internet queries use IN=`00 01`. |

Without compression, the QNAME `www.example.com.` takes 17 bytes. QTYPE A uses two bytes, `00 01`, and QCLASS IN uses `00 01`, so the Question is 21 bytes long. There is no TTL here: a Question states what is being asked; it is not answer data to cache. DNS UPDATE uses the same three-field shape in its Zone section, but names and interprets the fields as ZNAME, ZTYPE, and ZCLASS to identify the zone being updated.

### A resource record describes one piece of data

A **resource record (RR)** associates data with an owner name. Figure 11-8 shows its fixed fields and variable-length parts:

| Field | Size | Meaning |
| --- | --- | --- |
| NAME | Variable | The owner name to which the data belongs. |
| TYPE | 16 bits | How to interpret RDATA; A=`00 01`, for example. |
| CLASS | 16 bits | The data class; ordinary Internet data uses IN=`00 01`. |
| TTL | 32 bits | The maximum number of seconds the RR can be used from cache before the source should be consulted again. |
| RDLENGTH | 16 bits | The number of RDATA bytes encoded immediately after this field. |
| RDATA | Variable | The content, whose format depends on TYPE and CLASS. |

DNS multi-byte integers use network byte order, with the most significant byte first. For example, an uncompressed A RR can map `www.example.com.` to `192.0.2.42` with a 300-second TTL. NAME takes 17 bytes; TYPE and CLASS take two bytes each; TTL 300 (`0x012c`) is encoded as `00 00 01 2c`; RDLENGTH is `00 04`; and RDATA is the four bytes `c0 00 02 2a`. The complete RR is 31 bytes. This address belongs to a documentation block, not a real server. RDLENGTH tells the parser where RDATA ends, but the parser still interprets that data according to TYPE and CLASS: A contains a four-byte IPv4 address, while other record types have other layouts.

- **Answer** usually contains the RRset answering the question.
- **Authority** may contain SOA for a negative answer or an NS referral.
- **Additional** may contain glue, helpful addresses, or OPT.

Not all data in Additional is an “extra answer to trust.” A client must know the RR type and which rules allow it to use the data. An RRset is usually the unit of processing; records sharing owner, class, and type must have the same TTL.

## On the wire, a name is a sequence of length-prefixed labels

A DNS message does not send a domain name as a text string separated by dots. It splits the name into labels; a one-byte (octet) length comes before each label and states how many data bytes follow. The name `www.pearson.com.` in Figure 11-4 therefore has three ordinary labels followed by the root label, the unnamed root node:

| Name part | Length octet | Content octets | Wire form |
| --- | --- | --- | --- |
| `www` | `03` = 3 | `77 77 77` | `03 77 77 77` |
| `pearson` | `07` = 7 | `70 65 61 72 73 6f 6e` | `07 70 65 61 72 73 6f 6e` |
| `com` | `03` = 3 | `63 6f 6d` | `03 63 6f 6d` |
| Root | `00` = 0 | None | `00` |

Joining the bytes gives `03 77 77 77 07 70 65 61 72 73 6f 6e 03 63 6f 6d 00`, for a total of 17 bytes. The dots in the written name help us see label boundaries; on the wire, the length bytes mark those boundaries. The final zero-length label marks the root and makes the end of the name explicit.

The low six bits of an ordinary length octet carry the label length, so one label can contain at most 63 bytes. An expanded name can contain at most 255 bytes, including its length bytes and the root. These limits count bytes, not characters; counting displayed Unicode characters does not safely measure a label's wire length. DNS can carry binary bytes, while applications apply their own rules for which names they accept. For an internationalized name, an IDNA-aware application converts each valid Unicode label to an ASCII A-label with the `xn--` prefix for use with DNS; DNS itself does not convert Unicode or run Punycode. Figure 11-4 shows the uncompressed encoding.

## A compression pointer reuses a suffix already sent

Figure 11-5 uses `usc.edu.` and `ucla.edu.` to show that a message need not send the same suffix again. To read the diagram, temporarily treat the first byte of its name area as offset 0:

```text
03 75 73 63 03 65 64 75 00
|  usc  |  |  edu  | root
0       4          8
```

In the diagram, the `edu` label starts at offset 4. The two pointer bytes are `c0 04`: the two high bits `11` mark a pointer, while the remaining 14 bits encode offset 4. In a real DNS packet, the offset is always measured from the beginning of the entire message, not from QNAME or a section. For example, the DNS header is 12 bytes; if QNAME begins immediately after it, `usc.edu.` starts at offset 12 and `edu` starts at offset 16. The actual pointer is then `c0 10`, not `c0 04`; the `ucla.edu.` name is encoded as `04 75 63 6c 61 c0 10`. The parser jumps to offset 16, reads `edu` through the root label, and expands the name to `ucla.edu.`. The pointer ends the current name; no root byte follows it.

In this example, a full `ucla.edu.` name takes 10 octets: one length octet plus four `ucla` bytes, one length octet plus three `edu` bytes, and the root. Replacing that suffix with `c0 04` leaves 7 octets, saving 3. The book's prose says the saving is 4 bytes, but that number does not match a direct count of the encoding above. A sender may choose not to compress names it creates, but a receiver must understand pointers. If a name appears in RDATA with an RDLENGTH field, that length counts the bytes actually encoded in the message, not the expanded name length.

A parser must still validate that a pointer stays within the message, enforce length limits, and prevent loops. Network input is untrusted; an invalid offset must not make the parser read beyond the message or loop forever.

## EDNS extends a message; it does not remove path limits

Classic DNS over UDP limited a message to 512 bytes. EDNS(0) extends the protocol with an OPT pseudo-RR in the Additional section. This is control metadata for one DNS transaction, not zone data: OPT is not stored in a zone, cached, or forwarded unchanged like an ordinary RR, and a message may contain at most one OPT. EDNS is **hop-by-hop**: a stub resolver, recursive resolver, and authoritative server negotiate separately on each leg; each resolver creates its own OPT for the next query.

OPT has Type 41 and a root (`0`) Name. Its CLASS field carries the largest UDP payload the sender can receive; CLASS does not mean class IN here. The ordinary RR's four-byte TTL field is reinterpreted as an extended response code, EDNS version, and flags. RDATA contains zero or more options in code–length–data form:

| OPT field | Size | Meaning |
| --- | ---: | --- |
| NAME | one DNS name | Must be the root, encoded as byte `0`. |
| TYPE | 2 bytes | Type 41, identifying OPT. |
| CLASS | 2 bytes | Maximum UDP payload the sender can receive; it should reflect the receiver's actual capacity. |
| TTL | 4 bytes | 8-bit Extended RCODE, 8-bit EDNS Version, then 16-bit Flags. Version `0` is EDNS(0); the DO flag says the resolver can receive DNSSEC records, while undefined Z bits must be sent as zero. |
| RDLENGTH | 2 bytes | Total RDATA length for all options. |
| RDATA | variable | A sequence of options; each has a 2-byte code, 2-byte length, and exactly that many data bytes. |

The book calls the fixed part 10 bytes because it counts from TYPE through RDLENGTH; on the wire, the one-byte root NAME precedes it, so an OPT with no options occupies 11 bytes. `RDLENGTH` counts only option data, not the fixed fields. A parser that does not recognize an option code ignores that option under EDNS rather than misinterpreting it as a DNS record.

EDNS combines the OPT's 8-bit Extended RCODE with the DNS header's 4-bit RCODE to form a 12-bit code. For example, `BADVERS` is full value 16: OPT carries the high part `1`, while the header carries the low part `0`. It is the response when a server does not support the EDNS version requested. When a valid request contains OPT, an EDNS responder includes OPT in its corresponding response. The book lists several error names used in DNS, but they occupy different fields:

| Code | Meaning | Field that carries it |
| ---: | --- | --- |
| 16 | `BADVERS`: EDNS version is unsupported | 12-bit RCODE combined from OPT and the DNS header |
| 16 | `BADSIG`: TSIG signature is invalid | TSIG RR Error |
| 17 | `BADKEY`: TSIG key is not recognized | TSIG RR Error |
| 18 | `BADTIME`: timestamp is outside the allowed window | TSIG RR Error |
| 19 | `BADMODE`: TKEY mode is unsupported | TKEY RR Error |
| 20 | `BADNAME`: TKEY key name is duplicated | TKEY RR Error |
| 21 | `BADALG`: TKEY algorithm is unsupported | TKEY RR Error |
| 22 | `BADTRUNC`: TSIG signature is improperly truncated | TSIG RR Error |

RFC 6895 confirms that value 16 was accidentally assigned to both `BADVERS` and `BADSIG`; therefore, a code cannot be interpreted without knowing whether it came from the header/OPT or a TSIG/TKEY Error field. The book's table reflects RFCs from its publication period; the field location determines the meaning when reading a packet.

The DO flag is called “DNSSEC OK”, but its precise meaning is that the resolver indicates it **can receive** DNSSEC records for processing; setting DO alone does not mean the data has been validated. Signature validation, the trust chain, and the DNSSEC result belong to the separate validation process.

Options let EDNS grow without repeatedly changing the fixed RR structure. For example, NSID uses option code `3`: a client sends an empty request and a server may return an operator-chosen byte string identifying itself. This is useful when one anycast address represents many resolvers, but NSID only answers “which server replied”; it does not authenticate the server and is not automatically passed from one hop to the next.

Thus, 512 bytes is the classic DNS message limit when EDNS is not used, not an absolute limit for modern DNS. But advertising a large UDP size does not guarantee that the network will carry a large packet: IP fragmentation, firewalls, and middleboxes may drop the response. If a response is truncated, TC=1 tells the client it needs the complete data over a suitable transport.

## TCP is required for general-purpose DNS

Traditional DNS uses UDP and TCP on port 53. A resolver may start with UDP; when it receives TC=1 or needs a large message, it retries over TCP. General-purpose DNS implementations must support both UDP and TCP under RFC 7766, including stub resolvers, recursive servers/forwarders, and authoritative servers.

Over TCP, DNS adds a 2-byte message-length prefix before the DNS message. A TCP stream may split one message across several segments or combine consecutive bytes; the receiver must use the prefix rather than assume that one segment equals one query. AXFR zone transfers use TCP because a complete zone can be very large. DoT, DoH, and DoQ are separately secured transports; do not confuse them with classic DNS running directly on port 53.

## Zone transfers keep authoritative servers synchronized

Each zone has an SOA at its apex, the zone's root name. A secondary uses SOA fields to decide whether its copy needs an update.

| SOA field | Operational meaning |
| --- | --- |
| MNAME | The server named as the primary source of the zone data in the protocol definition. |
| RNAME | A domain-name encoding of the mailbox responsible for the zone; for example, `hostmaster.example.net.` commonly represents `hostmaster@example.net`. |
| SERIAL | A 32-bit zone version that must advance when the zone changes. Compare it with DNS serial arithmetic and wraparound, not as an unbounded integer. |
| REFRESH | How long a secondary waits before querying the SOA again to check the serial. |
| RETRY | How long to wait before trying again if a check could not be completed. |
| EXPIRE | The limit for keeping an old copy when the secondary cannot check with the primary. After it expires, the copy is no longer considered valid authoritative data. |
| MINIMUM | Historically described as a “default TTL”; under RFC 2308 it now limits how long a negative answer may be cached. |

The time fields are measured in seconds. The basic cycle is: a secondary loads a valid zone → waits REFRESH → asks the primary source for its SOA → if the serial is equal, starts another REFRESH interval; if the query fails, retries after RETRY; if the serial is newer, obtains changes with IXFR or AXFR. If it cannot successfully check for the entire EXPIRE interval, it must discard the stale copy instead of continuing to answer authoritatively as if it were current. Software may vary in scheduling details, but these SOA values define the operational thresholds.

**Do not confuse EXPIRE with an RR's TTL.** EXPIRE controls how long a secondary's zone copy can remain trusted during loss of contact with its primary; TTL controls how long another resolver may cache an RR after receiving an answer. A longer EXPIRE can help a secondary tolerate a primary outage, but it also permits serving an older copy for longer.

Read `MINIMUM` according to current standards rather than historical tool labels. Under RFC 2308, an authoritative server sets the SOA TTL in an NXDOMAIN/NODATA response to the smaller of `SOA.MINIMUM` and the SOA's own TTL; that value is how long a resolver may cache the negative answer. It is no longer a general default TTL for every positive RR in the zone. In a master file, `$TTL` supplies the default for records without an explicit TTL.

The Berkeley output captured in the book shows `REFRESH=10800` seconds, `RETRY=1800` seconds, and `EXPIRE=3600000` seconds. These are a historical snapshot, not a recommended configuration today. The tool printed `MINIMUM=300` as “default TTL”; to interpret a current configuration, use RFC 2308's negative-caching meaning rather than infer a default for all answers.

A secondary needs to know whether a zone has changed. The SOA serial acts as a version; DNS uses serial number arithmetic with wraparound when comparing serials.

- **AXFR** transfers the full zone; it is commonly used when a new secondary lacks a suitable copy.
- **IXFR** sends the changes since the serial held by the secondary, if the server retains enough history.
- **NOTIFY** tells a secondary that a change may have occurred; the secondary checks SOA and chooses IXFR or AXFR.

NOTIFY is a prompt, not a zone update and not a substitute for checking the serial. If NOTIFY is lost, the refresh timer remains as a fallback. A secondary should switch to a new zone copy only after receiving and validating the transfer successfully.

Figure 11-18 can be read as a synchronization protocol: the primary sends NOTIFY (if used), the secondary asks for SOA to compare serials, and then requests AXFR or IXFR. The secondary does not copy zone contents from the NOTIFY message. Figure 11-23 also shows an old trace that retransmits NOTIFY twice, 15 seconds apart; that is behavior in the capture, not a universal server interval. RFC 1996 suggests a default interval of about 60 seconds and at most five retransmissions, while allowing administrators to configure the delay and retry count.

IXFR also has a useful case in Figures 11-21–11-22: if the client's serial is equal to or newer than the server's current serial, the response is not empty. The server returns one current SOA to indicate that there is no delta to transfer. If the client is behind and the server still has the change history, it can send deltas; if suitable history is unavailable, the server may send the full zone as AXFR. Thus, “IXFR” describes the request type, while the amount returned depends on version state and which history the server retains.

A zone transfer can reveal a list of internal hosts. Restrict the sources allowed to use AXFR/IXFR, authenticate transfers appropriately with TSIG when needed, and do not enable broad transfers just for convenient debugging.

## DNS UPDATE changes a zone conditionally

RFC 2136 DNS UPDATE sends a request to an authoritative server for a zone. A message updates only one zone; it can include prerequisites that require the current state to match before records are added or deleted. The server evaluates prerequisites first, then applies the set of changes as one logical operation: if a prerequisite fails, the update is not performed.

Suppose we want to change **api.example.net.** from **203.0.113.8** to **203.0.113.9** without overwriting someone else's newer change:

1. Set a prerequisite that the current A RRset contains exactly **203.0.113.8**.
2. Delete the old RR and add the new A record.
3. The server accepts the change only if the prerequisite still holds when it processes the request.

This condition is like compare-and-set: it avoids reading an old value and accidentally overwriting a concurrent update. Updates still require authorization; RFC 2136 does not make a request trustworthy by itself. Secure Dynamic Update uses transaction authentication such as TSIG or SIG(0), plus policy specifying which principals may edit which names.

Figure 11-16 shows a concrete trace divided among DNS UPDATE's sections:

| Section | Contents in the trace | Meaning |
| --- | --- | --- |
| Zone | SOA for `dyn.home` | Identifies the zone the request wants to change. |
| Prerequisite | The CNAME RRset for `vista.dyn.home` does not exist (`CLASS=NONE`, TTL 0, empty RDATA) | Avoids writing A/AAAA addresses at a name that is currently an alias. This does not assert that the old A/AAAA address equals a specific value. |
| Update | Delete the current A and AAAA RRsets (`CLASS=ANY`, TTL 0, empty RDATA), then add new A and AAAA records with `CLASS=IN` | Replaces the data; the server checks prerequisites first and processes the update set atomically. |
| Response | Transaction ID `0x4089`, RCODE NOERROR | Matches the response to the request and reports that the server accepted this update. |

A successful response confirms only that the server accepted the update under its policy; it does not mean every resolver cache has expired or every secondary has finished synchronizing.

A home-router provider's “Dynamic DNS” commonly uses a separate API: a client logs in, sends its new public IP address, and renews a service name. Do not confuse that API with the standard DNS UPDATE opcode.

## Check your understanding

**EDNS advertises a 4096-byte UDP payload. Can we conclude every network will carry a 4096-byte response?**

No. The value describes the DNS endpoint's receive capability. MTU, fragmentation, firewalls, or middleboxes can still drop the packet; server and client need to handle truncation and TCP fallback.

**A response's OPT has Extended RCODE `1` and the DNS header has RCODE `0`. What is the full code? Is it `BADSIG`?**

The full code is `(1 << 4) | 0 = 16`, or `BADVERS`. `BADSIG` has the same number, 16, but appears in the Error field of a TSIG RR, so the two statuses are not interchangeable.

**A secondary receives NOTIFY. Should it immediately replace its zone with the contents of NOTIFY?**

No. NOTIFY only says a change may have occurred. The secondary checks the SOA serial, requests IXFR or AXFR, validates the transfer, and only then serves the new version.

**SOA.MINIMUM is `300`, and the SOA RR itself has TTL `900`. How long may a resolver cache an authoritative NXDOMAIN/NODATA answer under RFC 2308?**

The negative-answer TTL is the smaller value: 300 seconds. This does not set the default TTL for ordinary positive records; `$TTL` in the zone file provides that default when needed.

**Two clients want to update the same RR. How can a client avoid overwriting the other's change?**

Use a prerequisite that describes the expected RRset state; apply the delete/add only if that state still matches. This is a conditional update, not simply “write the new value.”

**A DNS message has a 12-byte header, and QNAME begins immediately afterward. If the first QNAME is `usc.edu.`, at what offset does `edu` begin, and which pointer can encode that suffix in `ucla.edu.`?**

`usc.edu.` starts at offset 12; the `edu` label follows a four-byte `usc` label field, so it starts at offset 16. The pointer is `c0 10`: its two high bits mark a pointer, and offset 16 replaces the repeated `edu` and root bytes. The second name's wire bytes are `04 75 63 6c 61 c0 10`.

**In an A RR, TTL is `00 00 01 2c`, RDLENGTH is `00 04`, and RDATA is `c0 00 02 2a`. What can we decode?**

The TTL is 300 seconds, RDATA is four bytes long, and the IPv4 address is `192.0.2.42`. This is a documentation-only address. We know RDATA represents an IPv4 address because TYPE is A; four bytes alone would not reveal the meaning without the type.

## Read next

- [DNS Recursive Resolvers and Delegation](../dns-recursive-resolution-delegation/)
- [DNS Records, Queries, and Security Risks](../dns-records-protocol-security/)
- [DNS Troubleshooting: NXDOMAIN, SERVFAIL, and Caches](../dns-troubleshooting-nxdomain-servfail/)
