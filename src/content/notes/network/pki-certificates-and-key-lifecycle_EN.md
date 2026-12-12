---
title: "Certificates, CAs, and key lifecycle in PKI"
category: "Network"
tags: ["network", "security", "pki", "certificate"]
description: "Understand X.509 chains, hostname validation, revocation, and the operational responsibilities of private keys."
sources:
  - title: "Internet X.509 Public Key Infrastructure Certificate and CRL Profile (RFC 5280)"
    url: "https://www.rfc-editor.org/rfc/rfc5280.html"
  - title: "Service Identity in TLS (RFC 9525)"
    url: "https://www.rfc-editor.org/rfc/rfc9525.html"
  - title: "Textual Encodings of PKIX, PKCS, and CMS Structures (RFC 7468)"
    url: "https://www.rfc-editor.org/rfc/rfc7468.html"
  - title: "PKCS #12: Personal Information Exchange Syntax (RFC 7292)"
    url: "https://www.rfc-editor.org/rfc/rfc7292.html"
  - title: "PBMAC1 in PKCS #12 Syntax (RFC 9879)"
    url: "https://www.rfc-editor.org/rfc/rfc9879.html"
  - title: "Server-Based Certificate Validation Protocol (RFC 5055)"
    url: "https://www.rfc-editor.org/rfc/rfc5055.html"
  - title: "OpenPGP (RFC 9580)"
    url: "https://www.rfc-editor.org/rfc/rfc9580.html"
updated: 2026-10-29
translationKey: "network/pki-certificates-and-key-lifecycle"
---

A Public Key Infrastructure (PKI) associates a public key with an identity through certificates and a CA chain. A client trusts a set of trust anchors, verifies each certificate signature along the chain to an anchor, then checks hostname, time, and usage according to policy.

## X.509 chains

A leaf certificate commonly contains a subject/SAN, public key, validity interval, key usage, and issuer. An intermediate CA signs the leaf; a root CA is already trusted in the trust store. A root is not trusted merely because its self-signature is valid; trust comes from the client's installation and policy.

For DNS services, the client matches the hostname against a DNS-ID in the Subject Alternative Name (SAN); the Common Name is not used to identify the service under RFC 9525. A valid certificate for a hostname still does not prove that the current backend is the intended service if the application connected to the wrong name.

A certificate also has a validity period, serial number, issuer, public key, and extensions that constrain use. `Basic Constraints` distinguishes CAs from end entities; `Key Usage` and `Extended Key Usage` limit operations or roles; a SAN can contain multiple DNS names; and AIA/CDP can point to issuer or status information. A client must understand and accept an extension marked critical, or certificate-path validation must fail according to the rules. A certificate binds identity to a key under a signed policy; it does not automatically grant application authorization.

CA-based PKI builds a chain from a leaf through intermediates to a trust anchor already installed on the machine. A valid signature at every link is not enough: the client must also validate the path, validity period, purpose, identity/hostname, and policy.

Not every system builds trust in the same way. X.509 PKI commonly uses CA-signed certificates to form a path to a trust anchor selected by the client. OpenPGP can rely on certification signatures between users and local policy about which people may act as trusted introducers — often called a *web of trust*. A valid signature shows which key signed the data; the trust policy determines whether that signature creates a trusted path ([RFC 9580](https://www.rfc-editor.org/rfc/rfc9580.html)).

Path checking can also be delegated to a server through SCVP. A client sends a certificate and the policy to apply; the server builds or validates the path, potentially including revocation checks, and returns a result. This reduces client-side work but does not answer whether the client should trust that server and policy. SCVP does not provide confidentiality by itself, so the request and response need integrity and, when required, confidentiality from a protected transport or message mechanism ([RFC 5055](https://www.rfc-editor.org/rfc/rfc5055.html)).

## File encodings and certificate bundles

Separate the **data structure** from **how it is written to a file**. DER is a binary encoding for an ASN.1 structure. PEM is a text form with `BEGIN`/`END` labels, commonly carrying DER data represented with Base64. PEM is convenient for text tools, but it does not encrypt or protect a private key by itself. A file extension such as `.cer` or `.crt` does not always tell you whether the contents are DER or PEM; inspect the actual format and contents ([RFC 7468](https://www.rfc-editor.org/rfc/rfc7468.html)).

PKCS #12, commonly named with `.p12` or `.pfx`, is a **transfer container** that can package certificates, private keys, and related information. It may contain both public certificates and secrets that need protection; setting a password is not a substitute for checking the protection algorithms and compatibility. RFC 9879 adds PBMAC1 to PKCS #12 so integrity protection can use more modern key-derivation mechanisms; older software may not understand that option. When exporting, importing, or converting with a tool such as OpenSSL, confirm whether the container includes a private key and restrict access to the resulting file ([RFC 7292](https://www.rfc-editor.org/rfc/rfc7292.html), [RFC 9879](https://www.rfc-editor.org/rfc/rfc9879.html)).

## Expiration, revocation, and renewal

An expiring certificate needs renewal before its deadline and a correct service reload. CRL and OCSP revocation each have availability, privacy, and caching trade-offs; some clients soft-fail or do not check online. Do not rely on revocation as the only way to retire a compromised secret or key.

A CRL is a CA-signed list, usually containing revoked serial numbers and an update time. OCSP reports status for a specific certificate. In both cases, the client must trust the signature and chain and decide how to behave when status cannot be retrieved. Revoking a certificate does not erase an exposed private key, so the key and certificate must be replaced and every place using that key must be addressed.

## Private keys

Protect private keys against unauthorized reading, backup, and logging; use an HSM or KMS when the threat model calls for it. Rotation needs an overlap period so clients and servers can update. A certificate may be copied to many servers, so understand the scope of a compromise.

## Summary

- A certificate connects a public key to an identity through a CA chain.
- Trust anchors come from a trust store and policy, not only mathematical signatures.
- Hostname, validity period, and key usage all require validation.
- Revocation and renewal have operational and availability trade-offs.
- DER/PEM are encodings; PKCS #12 is a container that may include a private key.
- Delegating validation to SCVP does not remove trust in the validator or its policy.
- Private-key lifecycle is central to TLS and IPsec security.

## Check your understanding

**Does a correctly signed certificate chain mean the client should trust it?** Not yet. The chain must reach a trust anchor and satisfy hostname and policy checks.

**Can a certificate for `api.example.com` be used for every subdomain?** No, unless the SAN and wildcard rules allow it.

**Do clients always check OCSP and fail closed?** Client behavior varies.

**Does PEM encrypt a private key by itself?** No. It is a text encoding; the private key needs its own protection.

**Does transferring a certificate in PKCS #12 make the client trust it?** No. The container packages data; the client still validates the chain, identity, and policy.

## Read next

Return to [TLS](/en/notes/network/network-security-foundations-tls/) to connect PKI to the handshake.
