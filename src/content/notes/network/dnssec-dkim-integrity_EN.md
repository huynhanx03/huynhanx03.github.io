---
title: "DNSSEC and DKIM: authenticating DNS and email"
category: "Network"
tags: ["network", "dnssec", "dkim", "email security"]
description: "Understand the DNSSEC chain of trust and DKIM signatures, and what neither mechanism guarantees."
sources:
  - title: "DNS Security Introduction and Requirements (RFC 4033)"
    url: "https://www.rfc-editor.org/rfc/rfc4033.html"
  - title: "Resource Records for the DNS Security Extensions (RFC 4034)"
    url: "https://www.rfc-editor.org/rfc/rfc4034.html"
  - title: "Protocol Modifications for the DNS Security Extensions (RFC 4035)"
    url: "https://www.rfc-editor.org/rfc/rfc4035.html"
  - title: "DNS Security Extensions (DNSSEC)"
    url: "https://www.rfc-editor.org/rfc/rfc9364.html"
  - title: "DNSSEC Hashed Authenticated Denial of Existence (RFC 5155)"
    url: "https://www.rfc-editor.org/rfc/rfc5155.html"
  - title: "Preventing Use of Recursive Nameservers in Reflector Attacks (RFC 5358)"
    url: "https://www.rfc-editor.org/rfc/rfc5358.html"
  - title: "Network Ingress Filtering (BCP 38 / RFC 2827)"
    url: "https://www.rfc-editor.org/rfc/rfc2827.html"
  - title: "DNSSEC Cryptographic Algorithm Recommendation Update Process (RFC 9904)"
    url: "https://www.rfc-editor.org/rfc/rfc9904.html"
  - title: "DNSSEC Algorithm Numbers Registry"
    url: "https://www.iana.org/assignments/dns-sec-alg-numbers"
  - title: "DNSSEC DS Digest Algorithms Registry"
    url: "https://www.iana.org/assignments/ds-rr-types"
  - title: "DNS64: DNS Extensions for Network Address Translation from IPv6 Clients to IPv4 Servers (RFC 6147)"
    url: "https://www.rfc-editor.org/rfc/rfc6147.html"
  - title: "Secret Key Transaction Authentication for DNS (TSIG) (RFC 8945)"
    url: "https://www.rfc-editor.org/rfc/rfc8945.html"
  - title: "DNS Request and Transaction Signatures (RFC 2931)"
    url: "https://www.rfc-editor.org/rfc/rfc2931.html"
  - title: "DomainKeys Identified Mail (DKIM) Signatures (RFC 6376)"
    url: "https://www.rfc-editor.org/rfc/rfc6376.html"
  - title: "Cryptographic Algorithm and Key Usage Update to DKIM (RFC 8301)"
    url: "https://www.rfc-editor.org/rfc/rfc8301.html"
  - title: "A New Cryptographic Signature Method for DKIM (RFC 8463)"
    url: "https://www.rfc-editor.org/rfc/rfc8463.html"
updated: 2026-10-29
translationKey: "network/dnssec-dkim-integrity"
---

DNSSEC and DKIM use digital signatures to authenticate data in different systems. DNSSEC authenticates DNS records through a chain of trust; DKIM attaches a signature to selected email headers and body content for a sending domain. Neither mechanism encrypts content or proves that a particular human is trustworthy.

## The DNSSEC chain

A zone signs record sets with a private key. DNSKEY and RRSIG records, together with DS records in the parent zone, connect the trust chain to the resolver's trust anchor. NSEC/NSEC3 can prove that a name or record does not exist according to the protocol.

A validating resolver checks signatures, validity, and the chain. If signed data is invalid, it may be treated as bogus and return SERVFAIL. Key rollover, delegation, and the registrar's DS record must be operated in sync.

In a query, the `DO` bit in the EDNS OPT record indicates that the client wants DNSSEC records. The `CD` bit in the DNS header tells the recursive resolver that the client wants data returned even if the resolver's validation fails, so the client can check it itself. In a response, the `AD` bit is the resolver's assertion that the relevant data was authenticated. A client should rely on it only when it trusts the resolver and has a secure path to that resolver ([RFC 4035](https://www.rfc-editor.org/rfc/rfc4035.html)).

A validating resolver classifies data as secure, insecure, bogus, or indeterminate. A delegation with no DS record may be authenticated as insecure; however, if a zone is validated as secure but a required signature is missing, the data may be bogus. Interpret a missing signature in the context of the chain of trust.

DNSKEY publishes a zone's public key; DS in the parent contains a digest that links a child zone key into the chain; and RRSIG signs an RRset. NSEC/NSEC3 lets a resolver authenticate a negative answer, such as the absence of a name or record type. NSEC exposes the ordering of zone names and may allow zone enumeration. NSEC3 hashes names, but does not make DNS secret: guessable names can still be tried, and DNSSEC provides neither confidentiality nor DoS protection. DNSSEC authenticates DNS data, not application users.

A zone using NSEC3 may also publish `NSEC3PARAM`, which carries parameters for the operator to generate the NSEC3 chain. A resolver uses NSEC3 records in a negative answer to verify the name interval; `NSEC3PARAM` does not encrypt names or replace the NSEC3 proof in the answer ([RFC 5155](https://www.rfc-editor.org/rfc/rfc5155.html)).

An NSEC record can reveal the next owner name in DNS order and the record types present at that name. If `alpha.example` points to `gamma.example`, a denial between those names both proves that the queried name does not exist and exposes a gap in the zone's name ordering. A reader can follow NSEC records to reconstruct the zone's owner names. NSEC3 hides that ordering behind hashes and makes collection more work; it is not encryption, so common or predictable names can still be guessed.

DNSSEC also does not prevent reflection or amplification. Follow a spoofed-source UDP request: an attacker sends a small query to an open resolver while putting the victim's address in the source field; the resolver sends a larger response, possibly containing DNSSEC records, and performs recursion only if the data is not already cached. The response goes to the victim. The signature authenticates DNS data in the response; it does not validate the query's source address or stop the response from being reflected. Restrict recursion to intended clients and filter spoofed source addresses at network edges; these are separate operational controls ([RFC 5358](https://www.rfc-editor.org/rfc/rfc5358.html), [BCP 38](https://www.rfc-editor.org/rfc/rfc2827.html)).

The book says DNSSEC signatures cannot be revoked. Read this as the lack of an immediate revocation mechanism for every cached copy, not as a claim that a signature stays valid forever: an `RRSIG` has inception and expiration times, and a validator must not use it outside that interval. If a key is exposed, the operator has to update data/signatures and coordinate key/DS rollover; stale cache entries mean recovery time also depends on TTLs and signature expiry ([RFC 4034](https://www.rfc-editor.org/rfc/rfc4034.html), [RFC 9364](https://www.rfc-editor.org/rfc/rfc9364.html)).

DNSSEC and transaction signatures protect different things. DNSSEC signs RRsets so a resolver can check the origin and integrity of zone data. TSIG uses a shared secret to authenticate a transaction between DNS agents configured with the same key, commonly for dynamic updates or zone transfers. SIG(0) signs a DNS message with a private key; a response can be bound to the request and the responding server. But a transaction signature does not directly authenticate each RRset the way DNSSEC does. TSIG/SIG(0) therefore do not replace DNSSEC, and a valid message signature does not itself decide who may update a zone ([RFC 2931](https://www.rfc-editor.org/rfc/rfc2931.html), [RFC 8945](https://www.rfc-editor.org/rfc/rfc8945.html)).

TSIG is a control record for one transaction, not DNS data to cache. The HMAC is calculated over the DNS message before TSIG is added, together with TSIG fields such as the key name, algorithm, signed time, and `Fudge` window. The TSIG record is then placed last in the Additional section. The signed time limits the replay window. A response MAC also depends on the validated request MAC, binding the response to that request. For a TCP zone transfer, later messages chain from the preceding MAC so an altered or hijacked stream can be detected ([RFC 8945](https://www.rfc-editor.org/rfc/rfc8945.html)).

Separate the book's example from a current configuration: the packet capture in Figure 18-45 uses HMAC-MD5 because that was the algorithm configured for the capture. RFC 8945 requires TSIG implementations to support HMAC-SHA-256 and recommends its use; HMAC-MD5 MUST NOT be used. The peers must still agree on the key name, algorithm, and secret. TSIG does not distribute the secret, so creating, storing, and rotating it are separate operational responsibilities.

When operating DNSSEC, choose the DNSKEY signing algorithm and DS digest from their separate IANA registries, then confirm that the signer, resolvers, and registrar all support them before a change. ECDSA P-256 with SHA-256 and Ed25519 are currently recommended for zone signing; SHA-256 is recommended for the DS digest. Check the registries during each design or rollover because statuses can change ([RFC 9904](https://www.rfc-editor.org/rfc/rfc9904.html), [DNSSEC Algorithm Numbers](https://www.iana.org/assignments/dns-sec-alg-numbers), [DS Digest Algorithms](https://www.iana.org/assignments/ds-rr-types)).

DNS64 may synthesize an AAAA record from an A record. The synthesized AAAA is not an original signed RRset, so the resolver must coordinate synthesis with DNSSEC validation; otherwise, a validating client may treat the synthetic data as bogus. [RFC 6147](https://www.rfc-editor.org/rfc/rfc6147.html) describes DNS64's interaction with DNSSEC and its limits.

## DKIM

The sender chooses header and body canonicalization rules and signs with a private key. The public key is published in DNS under a selector. The receiver looks up the key, verifies the signature, and may use the result together with SPF/DMARC when deciding how to handle the message.

DKIM proves that the message was signed by the corresponding key and that selected content has not changed under the signing rules; it does not prove the human author or guarantee that the message is not phishing. Forwarding or mailing-list modification can affect the signature, depending on what changes.

The selector `s=` and signing domain `d=` identify a TXT public-key record at a name such as `<selector>._domainkey.<domain>`. The `h=` tag lists the signed header fields; `bh=` is the body digest; and `b=` contains the signature over those fields and the canonicalized `DKIM-Signature` header (with the `b=` value empty during signing) ([RFC 6376](https://www.rfc-editor.org/rfc/rfc6376.html)). Canonicalization permits some common formatting changes while keeping the signature valid, but cannot guarantee that every part of a message's content or metadata is signed. DKIM confirms that the domain owning the key signed the message; that is not necessarily the displayed author or sender mailbox. SPF and DKIM can complement one another; recipient policy such as DMARC is a separate decision layer.

### Canonicalize before signing: simple and relaxed

The `c=` tag chooses header and body canonicalization independently, in the form `c=header/body`. If the tag is absent, the default is `simple/simple`. Canonicalization creates a representation for hashing; it does not change the email that is transmitted. The two modes differ in which formatting changes they ignore:

| Part | `simple` | `relaxed` |
| --- | --- | --- |
| Header | Preserves field names, letter case, and whitespace as received. | Lowercases field names, compresses whitespace, removes whitespace around the colon, and handles folded header lines. |
| Body | Preserves whitespace within lines; removes empty lines at the end and ensures the body ends in CRLF. | Compresses whitespace within a line to one space, removes whitespace at line ends, and removes empty lines at the end. |

For example, with the header `SUBJECT: <HTAB>Build   systems<SP>`, `simple` preserves the field name, capitalization, and whitespace while `relaxed` produces `subject:Build systems`. For the body `Deploy   now<SP><HTAB><CRLF><CRLF>`, `simple` keeps the trailing spaces and tab on the line but removes the final empty line; `relaxed` produces `Deploy now<CRLF>`. Because the header and body choices are independent, `c=relaxed/simple` tolerates some header-whitespace changes but remains sensitive to whitespace inside the body. A relay can still break the signature if it changes something the selected modes preserve.

Use `relaxed` carefully when whitespace carries visual meaning: changing spaces can alter ASCII-art layout while the normalized data remains the same and the signature still verifies. This rule helps email survive some formatting changes, but it also means the signature does not prove that every presentation is unchanged.

### Which headers and how many body bytes are actually signed?

`From` must appear in the `h=` list. Repeated names in `h=` select repeated headers from the bottom upward. For example, if two `Received` lines appear top to bottom as `mx-A`, then `mx-B`, the list `h=from:subject:received:received` signs `From`, `Subject`, then `Received: mx-B` before `Received: mx-A`. So you cannot assume that the “first header on screen” is the one signed when a field name occurs more than once.

A signer can list a name in `h=` more times than that header currently exists; this is called *oversigning*. The missing selection is signed as empty. If a relay later adds another header with that name, the data selected for verification changes and the signature no longer matches. This can detect header insertion; it does not decide which duplicate a mail application displays.

The optional `l=` tag limits the body hash to a prefix of `l` octets after canonicalization. If `l=` covers only the sentence `Invoice paid.`, text appended after it is outside the signed body portion. A verifier may still report a valid signature for the signed prefix even though the appended text is unprotected; its policy may reject that case. The tag can help with mailing lists that append footers, but it also leaves room for content outside the signature; `l=0` means the body is entirely unsigned. Read the DKIM result separately from which message content the signature actually covers.

## Trust and key management

A signature is useful only when the public key is fetched from DNS under the correct selector and the private key is protected. DKIM signers must use `rsa-sha256`; `ed25519-sha256` is another standardized signing option. Check receiver compatibility when choosing an algorithm, and plan key rotation, controlled TXT-record updates, and authentication monitoring ([RFC 8301](https://www.rfc-editor.org/rfc/rfc8301.html), [RFC 8463](https://www.rfc-editor.org/rfc/rfc8463.html)).

## Summary

- DNSSEC authenticates DNS data through a chain; it does not encrypt queries.
- DKIM verifies that selected email content was signed by a domain key identified by a selector.
- TSIG authenticates DNS transactions; it does not replace DNSSEC validation of RRsets.
- NSEC3PARAM supplies NSEC3 generation parameters; SIG(0) authenticates a message, not zone data.
- DNSSEC does not encrypt, prevent DoS, or stop NSEC from exposing zone names.
- DNSSEC can make responses larger; authenticating content does not stop source spoofing, reflection, or amplification.
- Neither mechanism proves that a human sender is trustworthy or that content is safe.
- DNS key and DS rollover need coordination and monitoring.
- Trust depends on private-key protection and correct public-key validation.

## Check your understanding

**Does DNSSEC make DNS queries private?** No.

**Does a DKIM pass mean an email is not phishing?** No. An attacker can sign with their own domain.

**Is having a public key enough to trust a signature?** The distribution source and validation chain must be trusted.

**With `c=relaxed/simple`, are extra spaces in a header and spaces between words in the body both ignored?** No. The header uses `relaxed`, so some whitespace changes are canonicalized; the body uses `simple`, so whitespace within a line still affects the signature.

**In `h=from:subject:received:received`, which of two `Received` headers is selected first?** The lower header in the header block is selected first, followed by the one above it.

**If `l=` covers only the first sentence and another line is appended afterward, must the new body fail DKIM?** No. Data after the signed prefix does not enter the body hash. A verifier may pass the signed portion, while its policy decides whether to accept the unsigned body tail.

**Can a valid DNSSEC response appear in a reflection attack?** Yes. The signature authenticates the record; recursion controls and source-address filtering address a resolver sending a response to a spoofed source.

**Does a valid SIG(0) prove every RRset in the message has a valid zone signature?** No. It authenticates the transaction/message under a trusted key; DNSSEC validates RRsets and their chain separately.

## Read next

The Network Services topic connects security to firewalls, NAT, and naming services.
